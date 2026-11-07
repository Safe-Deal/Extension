import ThemeProvider from "@mui/material/styles/ThemeProvider";
import React, { ReactNode, useEffect } from "react";
import { definePegasusMessageBus } from "@utils/pegasus/transport";
import { useSupplierStore, supplierStoreReady } from "@store/SupplierState";
import { browserWindow } from "../../utils/dom/html";
import { SafeDealTheme } from "../../utils/react/theme";
import { SiteMetadata } from "../../utils/site/site-information";
import { FloatingToolbar } from "../../e-commerce/client/components/toolbar/FloatingToolbar";
import { useAuthStore } from "@store/AuthState";
import { ProductsListMinimal } from "../../e-commerce/client/components/product/wholesale/ProductsListMinimal";
import { DealReportPanel } from "../deal-report/DealReportPanel";
import { ISupplierMessageBus, SupplierMessageType } from "../worker/worker";

const SupplierClient = (): ReactNode => {
  const { dealView } = useSupplierStore();
  const { isPremium } = useAuthStore();
  const { sendMessage } = definePegasusMessageBus<ISupplierMessageBus>();

  useEffect(() => {
    supplierStoreReady().then(() => {
      sendMessage(SupplierMessageType.LOAD_DEAL_REPORT, {
        document: SiteMetadata.getDomOuterHTML(browserWindow().document),
        url: {
          domain: SiteMetadata.getDomain(),
          domainURL: SiteMetadata.getDomainURL(),
          pathName: SiteMetadata.getPathName(),
          queryParams: SiteMetadata.getQueryParams(),
          url: SiteMetadata.getURL()
        },
        isPro: isPremium
      });
    });
  }, [isPremium]);

  return (
    <ThemeProvider theme={SafeDealTheme}>
      <FloatingToolbar
        Full={
          <DealReportPanel
            view={dealView}
            onCreateCompany={(name, country) => sendMessage(SupplierMessageType.CREATE_COMPANY, { document: "", url: emptyUrl(), name, country })}
            onStart={(quantity, destinationCountry) =>
              sendMessage(SupplierMessageType.START_DEAL_REPORT, { document: "", url: emptyUrl(), quantity, destinationCountry })
            }
            onRecheck={(reportId) => sendMessage(SupplierMessageType.RECHECK_DEAL_REPORT, { document: "", url: emptyUrl(), reportId })}
          />
        }
        Minimal={<ProductsListMinimal />}
        isLoading={false}
      />
    </ThemeProvider>
  );
};

function emptyUrl() {
  return { domain: "", domainURL: "", pathName: "", queryParams: "", url: "" };
}

export { SupplierClient };
