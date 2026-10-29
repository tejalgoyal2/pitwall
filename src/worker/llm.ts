// "Never-ending" free model pool.
//
// Every provider here speaks OpenAI-style chat completions with tool calling.
// Providers are enabled by the keys present in the environment; Cloudflare
// Workers AI is always available through the AI binding, so the pool never
// runs dry. On a rate limit, error or timeout we trip a short circuit breaker
// for that provider and fall through to the next one.

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}
export interface ToolCall { id: string; type: "function"; function: { name: string; arguments: string } }
export interface ToolDef { type: "function"; function: { name: string; description: string; parameters: unknown } }
export interface ChatResult { message: ChatMessage; provider: string; model: string; ms: number; usage?: { prompt_tokens?: number; completion_tokens?: number } }

export interface LlmEnv {
  AI: Ai;
  GROQ_API_KEY?: string; GEMINI_API_KEY?: string;
  OPENROUTER_API_KEY?: string; MISTRAL_API_KEY?: string;
  GROQ_MODEL?: string; GEMINI_MODEL?: string; OPENROUTER_MODEL?: string; MISTRAL_MODEL?: string;
  WORKERS_AI_MODEL?: string;
}

interface Provider { id: string; model: string; call: (msgs: ChatMessage[], tools: ToolDef[] | undefined, signal: AbortSignal) => Promise<ChatResult> }

const breaker = new Map<string, number>(); // provider -> retry-after epoch ms

function openAI(id: string, base: string, key: string, model: string, extra: Record<string, string> = {}): Provider {
  return {
    id, model,
    async call(messages, tools, signal) {
      const t = Date.now();
      const r = await fetch(`${base}/chat/completions`, {
        method: "POST", signal,
        headers: { "content-type": "application/json", authorization: `Bearer ${key}`, ...extra },
        body: JSON.stringify({ model, messages, tools, tool_choice: tools ? "auto" : undefined, temperature: 0.2, max_tokens: 700 }),
      });
      if (!r.ok) throw Object.assign(new Error(`${id} ${r.status}`), { status: r.status });
      const j: any = await r.json();
      return { message: j.choices[0].message, provider: id, model, ms: Date.now() - t, usage: j.usage };
    },
  };
}

function workersAI(env: LlmEnv, model: string): Provider {
  return {
    id: "workers-ai", model,
    async call(messages, tools, signal) {
      const t = Date.now();
      const run = env.AI.run(model as any, { messages, tools, max_tokens: 700, temperature: 0.2 } as any) as Promise<any>;
      const j: any = await Promise.race([run, new Promise((_, rej) => signal.addEventListener("abort", () => rej(new Error("timeout"))))]);
      // Workers AI returns either OpenAI-shaped choices or the legacy {response, tool_calls}
      let message: ChatMessage;
      if (j?.choices?.[0]?.message) message = j.choices[0].message;
      else message = {
        role: "assistant", content: typeof j?.response === "string" ? j.response : j?.response ? JSON.stringify(j.response) : null,
        tool_calls: j?.tool_calls?.map((c: any, i: number) => ({ id: `call_${i}`, type: "function", function: { name: c.name, arguments: typeof c.arguments === "string" ? c.arguments : JSON.stringify(c.arguments ?? {}) } })),
      };
      return { message, provider: "workers-ai", model, ms: Date.now() - t, usage: j?.usage };
    },
  };
}

export function providers(env: LlmEnv): Provider[] {
  const p: Provider[] = [];
  // All four have a no-card free tier (Oct 2026). Model ids are overridable
  // because free catalogues rotate.
  if (env.GROQ_API_KEY) p.push(openAI("groq", "https://api.groq.com/openai/v1", env.GROQ_API_KEY, env.GROQ_MODEL ?? "llama-3.3-70b-versatile"));
  if (env.GEMINI_API_KEY) p.push(openAI("gemini", "https://generativelanguage.googleapis.com/v1beta/openai", env.GEMINI_API_KEY, env.GEMINI_MODEL ?? "gemini-3.5-flash-lite"));
  if (env.MISTRAL_API_KEY) p.push(openAI("mistral", "https://api.mistral.ai/v1", env.MISTRAL_API_KEY, env.MISTRAL_MODEL ?? "mistral-small-latest"));
  if (env.OPENROUTER_API_KEY) p.push(openAI("openrouter", "https://openrouter.ai/api/v1", env.OPENROUTER_API_KEY, env.OPENROUTER_MODEL ?? "openrouter/free", { "HTTP-Referer": "https://pitwall.tgoyal.me", "X-Title": "Pit Wall" }));
  const wa = env.WORKERS_AI_MODEL ?? "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  p.push(workersAI(env, wa));
  if (wa !== "@cf/meta/llama-4-scout-17b-16e-instruct") p.push(workersAI(env, "@cf/meta/llama-4-scout-17b-16e-instruct"));
  p.push(workersAI(env, "@cf/meta/llama-3.1-8b-instruct-fast"));
  return p;
}

export function poolStatus(env: LlmEnv) {
  const now = Date.now();
  return providers(env).map((p) => ({ id: p.id, model: p.model, coolingDown: (breaker.get(`${p.id}:${p.model}`) ?? 0) > now }));
}

/** Try providers in order until one answers. Throws only if every provider fails. */
export async function chat(env: LlmEnv, messages: ChatMessage[], tools?: ToolDef[], opts: { timeoutMs?: number; prefer?: string } = {}): Promise<ChatResult & { tried: string[] }> {
  const tried: string[] = [];
  let list = providers(env);
  if (opts.prefer) list = [...list.filter((p) => p.model === opts.prefer || p.id === opts.prefer), ...list.filter((p) => p.model !== opts.prefer && p.id !== opts.prefer)];
  let lastErr: unknown;
  for (const p of list) {
    const key = `${p.id}:${p.model}`;
    if ((breaker.get(key) ?? 0) > Date.now()) continue;
    tried.push(key);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), opts.timeoutMs ?? 12000);
    try {
      const r = await p.call(messages, tools, ac.signal);
      clearTimeout(timer);
      if (!r.message || (r.message.content == null && !r.message.tool_calls?.length)) throw new Error("empty response");
      return { ...r, tried };
    } catch (e: any) {
      clearTimeout(timer);
      lastErr = e;
      const cool = e?.status === 429 ? 60_000 : 15_000;
      breaker.set(key, Date.now() + cool);
    }
  }
  throw Object.assign(new Error(`all providers failed: ${String(lastErr)}`), { tried });
}
