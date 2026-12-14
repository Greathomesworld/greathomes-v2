export type RuntimeEnvironment =
  | 'ai-studio'
  | 'preview'
  | 'staging'
  | 'production'
  | 'development'
  | 'test';

export function isAiStudioRuntime(env?: NodeJS.ProcessEnv): boolean;
export function resolveRuntimeEnvironment(env?: NodeJS.ProcessEnv): RuntimeEnvironment;
export function isPreviewRuntime(env?: NodeJS.ProcessEnv): boolean;
export function isProductionRuntime(env?: NodeJS.ProcessEnv): boolean;
export function isPreviewOrProdDeployment(env?: NodeJS.ProcessEnv): boolean;
export function isServerlessRuntime(env?: NodeJS.ProcessEnv): boolean;
