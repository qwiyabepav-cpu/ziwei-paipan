/**
 * AI provider 配置解析（/api/interpret 用）
 *
 * 只认 `.env.example` 里已存在的变量，不新增命名：
 *   AI_PROVIDER=deepseek | mimo
 *   DEEPSEEK_API_KEY
 *   MIMO_API_KEY / MIMO_BASE_URL / MIMO_MODEL
 *
 * 返回 null 表示「未配置」——调用方必须据此返回 503，而不是 404。
 */

export interface ProviderConfig {
  /** OpenAI 兼容接口的根地址，不带结尾斜杠，不含 /chat/completions */
  baseURL: string;
  apiKey: string;
  model: string;
}

export type ProviderEnv = Record<string, string | undefined>;

const DEEPSEEK_DEFAULT_BASE_URL = 'https://api.deepseek.com/v1';
const DEEPSEEK_DEFAULT_MODEL = 'deepseek-chat';

function str(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * 解析当前环境下的 provider 配置。
 *
 * 规则：
 * - `AI_PROVIDER` 缺省时按 `deepseek` 处理（与 .env.example 默认值一致）；
 * - `deepseek`：只需 DEEPSEEK_API_KEY，baseURL/model 用官方默认值；
 * - `mimo`：baseURL/model 没有可考的公共默认值，三项都必须显式配置；
 * - provider 未知或缺 key → null（→ 503）。
 */
export function resolveProvider(env: ProviderEnv = process.env): ProviderConfig | null {
  const provider = str(env.AI_PROVIDER).toLowerCase() || 'deepseek';

  if (provider === 'deepseek') {
    const apiKey = str(env.DEEPSEEK_API_KEY);
    if (!apiKey) return null;
    return {
      baseURL: DEEPSEEK_DEFAULT_BASE_URL,
      apiKey,
      model: DEEPSEEK_DEFAULT_MODEL,
    };
  }

  if (provider === 'mimo') {
    const apiKey = str(env.MIMO_API_KEY);
    const baseURL = str(env.MIMO_BASE_URL);
    const model = str(env.MIMO_MODEL);
    if (!apiKey || !baseURL || !model) return null;
    return { baseURL: trimTrailingSlash(baseURL), apiKey, model };
  }

  return null;
}

/** 拼接 OpenAI 兼容的 chat completions 地址。 */
export function chatCompletionsUrl(baseURL: string): string {
  return `${trimTrailingSlash(baseURL)}/chat/completions`;
}
