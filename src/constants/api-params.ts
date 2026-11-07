function isLocalDev(): boolean {
  return typeof IS_DEBUGGER_ON !== "undefined" && IS_DEBUGGER_ON;
}

export const API_URL = isLocalDev() ? "http://127.0.0.1" : "https://api.joinsafedeal.com";
export const WEB_APP_URL = isLocalDev() ? "http://localhost:3000" : "https://www.joinsafedeal.com";
export const SHOPPING_URL = "https://www.joinsafedeal.com/shopping?mode=ext";
export const EXTENSION_AUTH_PATH = "https://www.joinsafedeal.com/accounts/authorize/extension";
