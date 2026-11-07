import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { SupplierClient } from "../../client/SupplierClient";

jest.mock("@mui/material/styles/ThemeProvider", () => ({ children }) => <div>{children}</div>);
jest.mock("@utils/pegasus/transport", () => ({
  definePegasusMessageBus: () => ({ sendMessage: jest.fn() })
}));
jest.mock("@store/SupplierState", () => ({
  useSupplierStore: () => ({ dealView: { kind: "no-company" } }),
  supplierStoreReady: () => Promise.resolve()
}));
jest.mock("@store/AuthState", () => ({
  useAuthStore: () => ({
    isPremium: true,
    session: { access_token: "test-token" },
    requestLogin: jest.fn()
  })
}));
jest.mock("../../../utils/site/site-information", () => ({
  SiteMetadata: {
    getDomOuterHTML: () => "",
    getDomain: () => "www.alibaba.com",
    getDomainURL: () => "https://www.alibaba.com",
    getPathName: () => "/product-detail/x.html",
    getQueryParams: () => "",
    getURL: () => "https://www.alibaba.com/product-detail/Custom-8215_1601952870102.html"
  }
}));
jest.mock("../../../utils/dom/html", () => ({
  browserWindow: () => ({ document: {} })
}));
jest.mock("../../../e-commerce/apps/shopping/ui/ShoppingApp", () => () => null);

describe("deal report toolbar", () => {
  it("shows the Safe Deal chip until click, then the company form", async () => {
    render(<SupplierClient />);
    expect(screen.getByAltText("Safe Deal Logo")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save company" })).toBeNull();
    await userEvent.click(screen.getByAltText("Safe Deal Logo"));
    expect(screen.getByRole("button", { name: "Save company" })).toBeTruthy();
    expect(screen.getByLabelText("Company name")).toBeTruthy();
  });
});
