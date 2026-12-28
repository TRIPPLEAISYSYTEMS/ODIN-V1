export type AiProviderId =
  | 'GEMINI'
  | 'OPENAI'
  | 'ANTHROPIC'
  | 'OPENROUTER'
  | 'DEEPSEEK'
  | 'GROQ'
  | 'NVIDIA'
  | 'CUSTOM';

export interface AiProviderPreset {
  id: AiProviderId;
  name: string;
  desc: string;
  defaultModel: string;
  defaultBaseUrl?: string;
  recommendedModels: string[];
}

export interface PublicNewsFeedDefault {
  name: string;
  url: string;
}

export const BUILTIN_ALLOWED_AI_HOSTS: readonly string[] = [
  'api.openai.com',
  'openrouter.ai',
  'api.deepseek.com',
  'api.groq.com',
  'integrate.api.nvidia.com',
  'api.anthropic.com',
] as const;

export const PROVIDER_BASE_URL_DEFAULTS: Record<string, string> = {
  OPENAI: 'https://api.openai.com/v1',
  OPENROUTER: 'https://openrouter.ai/api/v1',
  DEEPSEEK: 'https://api.deepseek.com/v1',
  GROQ: 'https://api.groq.com/openai/v1',
  NVIDIA: 'https://integrate.api.nvidia.com/v1',
  CUSTOM: 'http://localhost:11434/v1',
};

export const DEFAULT_AI_MODELS: Record<AiProviderId, string> = {
  GEMINI: 'gemini-4-hydrogen',
  OPENAI: 'gpt-4o-mini',
  ANTHROPIC: 'claude-sonnet-4-5',
  DEEPSEEK: 'deepseek-chat',
  GROQ: 'llama-3.3-70b-versatile',
  NVIDIA: 'meta/llama-3.3-70b-instruct',
  OPENROUTER: 'deepseek/deepseek-chat',
  CUSTOM: 'llama3',
};

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'GEMINI',
    name: 'Google Gemini',
    desc: 'Native Google GenAI with ground search support',
    defaultModel: DEFAULT_AI_MODELS.GEMINI,
    recommendedModels: ['gemini-4-hydrogen', 'gemini-4-neon', 'gemini-4-carbon'],
  },
  {
    id: 'OPENAI',
    name: 'OpenAI',
    desc: 'Direct OpenAI Chat Completions (GPT-4.1, GPT-4o & o-series)',
    defaultModel: DEFAULT_AI_MODELS.OPENAI,
    recommendedModels: ['gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'o4-mini', 'o3-mini'],
  },
  {
    id: 'ANTHROPIC',
    name: 'Anthropic Claude',
    desc: 'Claude Sonnet 4.5, 3.5 Sonnet & Haiku',
    defaultModel: DEFAULT_AI_MODELS.ANTHROPIC,
    recommendedModels: ['claude-sonnet-4-5', 'claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'],
  },
  {
    id: 'DEEPSEEK',
    name: 'DeepSeek AI',
    desc: 'DeepSeek Chat & DeepSeek-R1 Reasoner',
    defaultModel: DEFAULT_AI_MODELS.DEEPSEEK,
    recommendedModels: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'GROQ',
    name: 'Groq',
    desc: 'Ultra-fast LPU inference (Llama 3.3 & GPT-OSS models)',
    defaultModel: DEFAULT_AI_MODELS.GROQ,
    recommendedModels: [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
    ],
  },
  {
    id: 'NVIDIA',
    name: 'NVIDIA NIM',
    desc: 'NVIDIA Hosted Llama, DeepSeek & Qwen models',
    defaultModel: DEFAULT_AI_MODELS.NVIDIA,
    recommendedModels: [
      'meta/llama-3.3-70b-instruct',
      'meta/llama-3.1-70b-instruct',
      'deepseek-ai/deepseek-r1',
      'qwen/qwen2.5-72b-instruct',
      'nvidia/llama-3.1-nemotron-70b-instruct',
    ],
  },
  {
    id: 'OPENROUTER',
    name: 'OpenRouter',
    desc: 'Unified gateway to hosted AI models',
    defaultModel: DEFAULT_AI_MODELS.OPENROUTER,
    recommendedModels: [
      'deepseek/deepseek-chat',
      'deepseek/deepseek-r1',
      'anthropic/claude-sonnet-4-5',
      'openai/gpt-4o',
    ],
  },
  {
    id: 'CUSTOM',
    name: 'Custom / Local OpenAI API',
    desc: 'Local vLLM, Ollama, LM Studio or self-hosted endpoint',
    defaultModel: DEFAULT_AI_MODELS.CUSTOM,
    defaultBaseUrl: PROVIDER_BASE_URL_DEFAULTS.CUSTOM,
    recommendedModels: ['llama3', 'qwen2.5', 'mistral'],
  },
];

export const DEFAULT_PUBLIC_NEWS_FEEDS: PublicNewsFeedDefault[] = [
  {
    name: 'Google Finance & FX Wire',
    url: 'https://news.google.com/rss/search?q=forex+OR+gold+XAU+OR+%22central+bank%22+OR+inflation+OR+%22interest+rates%22&hl=en-US&gl=US&ceid=US:en',
  },
  {
    name: 'MarketWatch Top Stories',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
  },
  {
    name: 'BBC Business Macro',
    url: 'https://feeds.bbci.co.uk/news/business/rss.xml',
  },
];
