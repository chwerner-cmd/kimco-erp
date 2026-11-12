// Replaced at package time: deploy/1-generar-paquete.ps1 runs `ng build --define APP_VERSION='yyyyMMdd-HHmm'`,
// the same stamp as the package name, so the screen tells which package is installed.
declare const APP_VERSION: string | undefined;

export const appVersion: string = typeof APP_VERSION === 'string' ? APP_VERSION : 'desarrollo';
