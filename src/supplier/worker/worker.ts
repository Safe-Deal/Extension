import { get } from "lodash";
import { debug, logError } from "@utils/analytics/logger";
import { useAuthStore } from "@store/AuthState";
import { initSupplierStoreBackend } from "@store/SupplierState";
import { definePegasusMessageBus } from "@utils/pegasus/transport";
import { SiteMetadata } from "../../utils/site/site-information";
import { ParsedHtml } from "../../utils/dom/html";
import { prepareDTO, preprocessAlibabaData } from "../stores/alibaba/alibaba-store";
import { analyzeSupplierProductByAI } from "../supplier-ai-api-service";
import { convertedAlibabaProduct } from "../mocks/alibaba-product-mock";
import { createDealReportClient } from "../deal-report/deal-report-client";
import type { ReportQuota } from "../deal-report/deal-report-client";
import { loadDealPage, pollDeal, readPageDeal, recheckDeal, startDeal, submitCompany } from "../deal-report/deal-report-state";
import type { PageDeal } from "../deal-report/deal-report-state";

export enum SupplierMessageType {
  ANALYZE_SUPPLIER = "analyzeSupplier",
  LOAD_DEAL_REPORT = "loadDealReport",
  CREATE_COMPANY = "createCompany",
  START_DEAL_REPORT = "startDealReport",
  RECHECK_DEAL_REPORT = "recheckDealReport"
}
export interface ISupplierRequestData {
  document: string;
  url: {
    domain: string;
    domainURL: string;
    pathName: string;
    queryParams: string;
    url: string;
  };
  isPro?: boolean;
  name?: string;
  country?: string;
  quantity?: number;
  destinationCountry?: string;
  reportId?: string;
}
export interface ISupplierMessageBus {
  [SupplierMessageType.ANALYZE_SUPPLIER]: (request: ISupplierRequestData) => Promise<void>;
  [SupplierMessageType.LOAD_DEAL_REPORT]: (request: ISupplierRequestData) => Promise<void>;
  [SupplierMessageType.CREATE_COMPANY]: (request: ISupplierRequestData) => Promise<void>;
  [SupplierMessageType.START_DEAL_REPORT]: (request: ISupplierRequestData) => Promise<void>;
  [SupplierMessageType.RECHECK_DEAL_REPORT]: (request: ISupplierRequestData) => Promise<void>;
}

let pollTimer: ReturnType<typeof setInterval> | null = null;

function stopPoll(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

export const initSupplier = async () => {
  const store = await initSupplierStoreBackend();
  debug("SupplierStore:: Supplier Store ready:", store);
  const { onMessage } = definePegasusMessageBus<ISupplierMessageBus>();
  const quotaFor = (): ReportQuota => {
    const view = store.getState().dealView;
    if (view && (view.kind === "ready" || view.kind === "done" || view.kind === "quota-used-up")) {
      return view.quota;
    }
    return { used: 0, limit: 20, resetsOn: "" };
  };
  const watch = (reportId: string) => {
    stopPoll();
    pollTimer = setInterval(() => {
      const token = useAuthStore.getState().session?.access_token;
      if (!token) {
        return;
      }
      void pollDeal(createDealReportClient(token), reportId, quotaFor()).then((dealView) => {
        store.getState().setDealView(dealView);
        if (dealView.kind !== "running") {
          stopPoll();
        }
      });
    }, 4000);
  };

  onMessage(SupplierMessageType.ANALYZE_SUPPLIER, async (request) => {
    const { setLoading, setAnalyzedItems, setSupplierAiDTO } = store.getState();
    try {
      if (!request || !request.data) {
        debug("Invalid request or missing data");
        setLoading(false);
        return;
      }
      const { url } = request.data;
      if (!url) {
        debug("Missing required data: url");
        setLoading(false);
        return;
      }
      const dom: ParsedHtml = SiteMetadata.getDom(request.data);
      const SupplierStoreData = preprocessAlibabaData(dom);
      const supplierAiDTO = prepareDTO(SupplierStoreData);
      const storeFeedbackUrl = get(SupplierStoreData, "globalData.seller.feedbackUrl");
      setSupplierAiDTO(supplierAiDTO);
      const aiResult = await analyzeSupplierProductByAI(supplierAiDTO);
      const safeDealAiResult = convertedAlibabaProduct(aiResult, url, storeFeedbackUrl);
      setAnalyzedItems(safeDealAiResult);
    } catch (error) {
      logError(error, "::SupplierStore Error!");
    } finally {
      setLoading(false);
    }
  });

  onMessage(SupplierMessageType.LOAD_DEAL_REPORT, async (request) => {
    const { setDealView, setDealPage, setLoading } = store.getState();
    try {
      const token = useAuthStore.getState().session?.access_token ?? "";
      const dom: ParsedHtml = SiteMetadata.getDom(request.data);
      const detailData = preprocessAlibabaData(dom);
      const page = readPageDeal(detailData, request.data?.url?.url ?? "");
      if (page) {
        setDealPage(page);
      }
      const dealView = await loadDealPage(createDealReportClient(token), Boolean(request.data?.isPro) && token.length > 0, page);
      setDealView(dealView);
      if (dealView.kind === "running") {
        watch(dealView.reportId);
      }
    } catch (error) {
      logError(error, "::DealReport load Error!");
      setDealView({ kind: "failed", reportId: "", error: "The deal report did not load" });
    } finally {
      setLoading(false);
    }
  });

  onMessage(SupplierMessageType.CREATE_COMPANY, async (request) => {
    const token = useAuthStore.getState().session?.access_token ?? "";
    const dealView = await submitCompany(createDealReportClient(token), {
      name: request.data?.name ?? "",
      country: request.data?.country ?? ""
    });
    store.getState().setDealView(dealView);
  });

  onMessage(SupplierMessageType.START_DEAL_REPORT, async (request) => {
    const token = useAuthStore.getState().session?.access_token ?? "";
    const page: PageDeal | null = store.getState().dealPage;
    if (!page) {
      store.getState().setDealView({ kind: "failed", reportId: "", error: "This page has no product id" });
      return;
    }
    const dealView = await startDeal(createDealReportClient(token), page, {
      quantity: request.data?.quantity ?? 0,
      destinationCountry: request.data?.destinationCountry ?? ""
    });
    store.getState().setDealView(dealView);
    if (dealView.kind === "running") {
      watch(dealView.reportId);
    }
  });

  onMessage(SupplierMessageType.RECHECK_DEAL_REPORT, async (request) => {
    const token = useAuthStore.getState().session?.access_token ?? "";
    const reportId = request.data?.reportId ?? "";
    const dealView = await recheckDeal(createDealReportClient(token), reportId);
    store.getState().setDealView(dealView);
    if (dealView.kind === "running") {
      watch(dealView.reportId);
    }
  });
};
