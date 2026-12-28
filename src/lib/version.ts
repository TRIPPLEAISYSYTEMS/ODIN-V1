declare const __ODIN_APP_VERSION__: string | undefined;

export const APP_VERSION: string =
  typeof __ODIN_APP_VERSION__ === 'string' && __ODIN_APP_VERSION__.trim().length > 0
    ? __ODIN_APP_VERSION__.trim()
    : '1.0.1';
