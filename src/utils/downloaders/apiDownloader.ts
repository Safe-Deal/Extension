import { API_URL } from "../../constants/api-params";
import { logError } from "../analytics/logger";
import { DownloadResult, Remote } from "./remote/remoteFetcher";

export const PRICE_TYPE = Object.freeze({
  AMAZON: "AMAZON",
  ALI_EXPRESS: "ALI_EXPRESS"
});
export class ApiDownloader {
  protected remote: Remote;

  protected url: string;

  protected ignoreCaching: boolean = false;

  constructor(restPath: string, ignoreCashing: boolean = false) {
    this.url = `${API_URL}${restPath}`;
    this.ignoreCaching = ignoreCashing;
  }

  public async post(data: any, customHeaders: Record<string, string> = {}): Promise<any> {
    try {
      const defaultHeaders = { "Content-Type": "application/json" };
      const mergedHeaders = { ...defaultHeaders, ...customHeaders };
      const response: DownloadResult = await Remote.postJson(this.url, data, this.ignoreCaching, mergedHeaders);
      return response?.response;
    } catch (error) {
      logError(
        new Error(
          `ApiDownloader:: Call Failed ${this.url} data:${JSON.stringify(data)} \nError ${JSON.stringify(error)}`
        )
      );
      return Promise.resolve(null);
    }
  }

  public async exchange(
    method: "GET" | "POST",
    data: unknown = undefined,
    customHeaders: Record<string, string> = {},
    fetchImpl: typeof fetch = fetch
  ): Promise<{ status: number; body: unknown }> {
    try {
      const response = await fetchImpl(this.url, {
        method,
        headers: { "Content-Type": "application/json", ...customHeaders },
        body: data === undefined ? undefined : JSON.stringify(data)
      });
      const text = await response.text();
      return { status: response.status, body: text ? (JSON.parse(text) as unknown) : null };
    } catch (error) {
      logError(new Error(`ApiDownloader:: Call Failed ${this.url} \nError ${JSON.stringify(error)}`));
      return { status: 0, body: null };
    }
  }
}
