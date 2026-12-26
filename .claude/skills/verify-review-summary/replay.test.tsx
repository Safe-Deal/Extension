// Runs every behaviour printed by ReviewSummary.tla against the real reviews worker, Pegasus store
// sync and Reviews component. Only the message transport and the reviews services are replaced.
import fs from "fs";
import React from "react";
import * as ReactDOM from "react-dom";
import { act, render, RenderResult } from "@testing-library/react";
import { ProductStore } from "@e-commerce/engine/logic/conclusion/conclusion-product-entity.interface";

type Action = "open" | "reopen" | "start" | "finish";
type Screen = Record<string, string>;
interface Step {
  action: Action;
  tab: string;
  product: string;
  id: number;
  outcome: "" | "ok" | "failed";
  patches: number;
  shown: Screen;
}
interface Message {
  data: unknown;
}
type Handler = (message: Message) => unknown;
interface Bus {
  sendMessage: (id: string, data: unknown) => Promise<unknown>;
  onMessage: (id: string, handler: Handler) => void;
  emitBroadcastEvent: (id: string, data: unknown) => Promise<void>;
  onBroadcastEvent: (id: string, handler: Handler) => void;
}
interface Page {
  product: string;
  listeners: Map<string, Handler>;
  wire: Array<{ id: string; data: unknown }>;
  Reviews: React.ComponentType<{ productId: string; store: ProductStore }>;
  panel: RenderResult | null;
}
interface Analysis {
  productId: string;
  answer: (response: object) => void;
  crash: (error: Error) => void;
}

// A summary fails when the service returns an error, or when it throws.
type FailureMode = "returns an error" | "throws";

const REVIEW_REQUEST = "reviewSummary";
const TOTAL_REVIEWS: Record<string, string> = { X: "1001", Y: "1002" };
const SERVICES: Array<[string, string]> = [
  ["@e-commerce/reviews/amazon/amazon-reviews-service", "AmazonReviewsService"],
  ["@e-commerce/reviews/aliexpress/aliexpress-reviews-service", "AliExpressReviewsService"],
  ["@e-commerce/reviews/ebay/ebay-reviews-service", "EbayReviewsService"],
  ["../../../src/supplier/reviews/alibaba-reviews-service", "AlibabaReviewsService"]
];

const clone = (value: unknown): unknown => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
const flush = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));

const response = (product: string, outcome: Step["outcome"]) => ({
  reviewsSummary: [{ section: "Pros", reviews: [`review of ${product}`] }],
  error: outcome === "failed" ? `summary of ${product} failed` : null,
  reviewsImages: [],
  ver: "test",
  totalReviews: TOTAL_REVIEWS[product],
  rating: "4"
});

// Each extension context has its own copy of every module, as in the browser.
const inContext = <T,>(bus: Bus, analyze: (data: { productId: string }) => Promise<object>, load: () => T): T => {
  let loaded: T;
  jest.isolateModules(() => {
    jest.doMock("react", () => React);
    jest.doMock("react-dom", () => ReactDOM);
    jest.doMock("@utils/pegasus/transport", () => ({
      definePegasusMessageBus: () => bus,
      definePegasusEventBus: () => bus,
      definePegasusBrowserAPI: () => ({ browser: null })
    }));
    SERVICES.forEach(([file, name]) => jest.doMock(file, () => ({ [name]: { analyze } })));
    jest.doMock("@e-commerce/client/components/product/components/Reviews/ReviewsImages", () => ({
      ReviewsImages: () => null
    }));
    jest.doMock("@e-commerce/client/components/product/components/Reviews/ReviewsImagesBigGallery", () => ({
      ReviewsImagesBigGallery: () => null
    }));
    loaded = load();
  });
  return loaded;
};

class Browser {
  constructor(private readonly failureMode: FailureMode) {}

  private readonly pages = new Map<string, Page>();

  private readonly workerHandlers = new Map<string, Handler>();

  private readonly sent: Array<{ tab: string; data: unknown }> = [];

  private readonly requests = new Map<number, unknown>();

  private readonly analyses: Analysis[] = [];

  private readonly running = new Map<number, Analysis>();

  async startWorker(): Promise<void> {
    const bus: Bus = {
      sendMessage: () => Promise.reject(new Error("the worker sends no messages")),
      onMessage: (id, handler) => this.workerHandlers.set(id, handler),
      onBroadcastEvent: () => undefined,
      emitBroadcastEvent: async (id, data) => this.pages.forEach((page) => page.wire.push({ id, data: clone(data) }))
    };
    const analyze = ({ productId }: { productId: string }) =>
      new Promise<object>((answer, crash) => {
        this.analyses.push({ productId, answer, crash });
      });
    const { initReviewsSummarizeWorker } = inContext(bus, analyze, () =>
      jest.requireActual<typeof import("@e-commerce/reviews/reviews-worker")>("@e-commerce/reviews/reviews-worker")
    );
    await initReviewsSummarizeWorker();
  }

  async perform(step: Step): Promise<number> {
    switch (step.action) {
      case "open":
        this.closePage(step.tab);
        this.loadPage(step.tab, step.product);
        await this.openPanel(step);
        return 0;
      case "reopen":
        this.pages.get(step.tab).panel.unmount();
        await this.openPanel(step);
        return 0;
      case "start": {
        const before = this.analyses.length;
        this.workerHandlers.get(REVIEW_REQUEST)({ data: this.requests.get(step.id) });
        await flush();
        if (this.analyses.length > before) this.running.set(step.id, this.analyses[before]);
        return this.deliverPatches();
      }
      case "finish": {
        const analysis = this.running.get(step.id);
        if (!analysis) throw new Error("the worker answered this request without asking the reviews service");
        if (step.outcome === "failed" && this.failureMode === "throws") {
          analysis.crash(new Error(`summary of ${analysis.productId} crashed`));
        } else {
          analysis.answer(response(analysis.productId, step.outcome));
        }
        await flush();
        return this.deliverPatches();
      }
      default:
        throw new Error(`unknown action ${step.action}`);
    }
  }

  screen(tabs: string[]): Screen {
    return Object.fromEntries(tabs.map((tab) => [tab, this.shown(tab)]));
  }

  close(): void {
    [...this.pages.keys()].forEach((tab) => this.closePage(tab));
  }

  private closePage(tab: string): void {
    this.pages.get(tab)?.panel?.unmount();
    this.pages.delete(tab);
  }

  private loadPage(tab: string, product: string): void {
    const page: Page = { product, listeners: new Map(), wire: [], Reviews: null, panel: null };
    const bus: Bus = {
      onMessage: () => undefined,
      emitBroadcastEvent: () => Promise.reject(new Error("a page broadcasts nothing")),
      onBroadcastEvent: (id, handler) => page.listeners.set(id, handler),
      sendMessage: async (id, data) => {
        if (id === REVIEW_REQUEST) {
          this.sent.push({ tab, data: clone(data) });
          return undefined;
        }
        return clone(await this.workerHandlers.get(id)({ data: clone(data) }));
      }
    };
    const unused = () => Promise.reject(new Error("a page never analyzes reviews"));
    page.Reviews = inContext(bus, unused, () =>
      jest.requireActual<typeof import("@e-commerce/client/components/product/components/Reviews/Reviews")>(
        "@e-commerce/client/components/product/components/Reviews/Reviews"
      )
    ).Reviews;
    this.pages.set(tab, page);
  }

  private async openPanel({ tab, id }: Step): Promise<void> {
    const page = this.pages.get(tab);
    page.panel = render(<page.Reviews productId={page.product} store={ProductStore.AMAZON} />);
    await flush();
    if (this.sent.length !== 1) throw new Error(`opening the panel sent ${this.sent.length} requests, expected 1`);
    this.requests.set(id, this.sent.pop().data);
  }

  private async deliverPatches(): Promise<number> {
    const counts = [...this.pages.values()].map((page) => page.wire.length);
    if (new Set(counts).size > 1) throw new Error(`tabs received different numbers of patches: ${counts.join(", ")}`);
    for (const page of this.pages.values()) {
      for (const { id, data } of page.wire.splice(0)) {
        act(() => {
          page.listeners.get(id)({ data });
        });
      }
    }
    await flush();
    return counts[0] ?? 0;
  }

  private shown(tab: string): string {
    const container = this.pages.get(tab)?.panel?.container;
    if (!container) return "closed";
    if (container.querySelector(".sd-review-summary__error")) return "error";
    const total = container.querySelector(".sd-review-summary__details__reviews")?.textContent;
    if (total === undefined) return "loading";
    if (total.startsWith("(0)")) return "blank";
    const product = Object.keys(TOTAL_REVIEWS).find((name) => total.includes(TOTAL_REVIEWS[name]));
    return container.textContent.includes(`review of ${product}`) ? product : `mixed: ${container.textContent}`;
  }
}

const describeStep = ({ action, tab, product, outcome }: Step): string =>
  ({
    open: `${tab} opens product ${product} and its Reviews panel`,
    reopen: `${tab} collapses the toolbar and opens Reviews on ${product} again`,
    start: `the worker picks up ${tab}'s request for ${product}`,
    finish: `the reviews service answers ${tab}'s request for ${product}: ${outcome}`
  })[action];

const describeScreen = (screen: Screen, patches: number): string =>
  `${Object.entries(screen)
    .map(([tab, shown]) => `${tab} shows ${shown}`)
    .join(", ")}, ${patches} patches`;

const replay = async (behaviour: Step[], failureMode: FailureMode): Promise<string | null> => {
  const browser = new Browser(failureMode);
  const path: string[] = [];
  try {
    await browser.startWorker();
    for (const step of behaviour) {
      path.push(`  ${path.length + 1}. ${describeStep(step)}`);
      let actual: string;
      try {
        const patches = await browser.perform(step);
        actual = describeScreen(browser.screen(Object.keys(step.shown)), patches);
      } catch (error) {
        actual = error instanceof Error ? error.message : String(error);
      }
      const expected = describeScreen(step.shown, step.patches);
      if (actual !== expected) {
        const failure = behaviour.some(({ outcome }) => outcome === "failed")
          ? [`  a failing service ${failureMode}`]
          : [];
        return [...path, ...failure, `  model: ${expected}`, `  code:  ${actual}`].join("\n");
      }
    }
    return null;
  } finally {
    browser.close();
  }
};

test("the real code does what the model says", async () => {
  const behaviours: Step[][] = JSON.parse(fs.readFileSync(process.env.REVIEW_SUMMARY_BEHAVIOURS, "utf8"));
  const mismatches: string[] = [];
  for (const behaviour of behaviours) {
    const fails = behaviour.some(({ outcome }) => outcome === "failed");
    const modes: FailureMode[] = fails ? ["returns an error", "throws"] : ["returns an error"];
    for (const mode of modes) {
      const mismatch = await replay(behaviour, mode);
      if (mismatch) mismatches.push(mismatch);
    }
  }
  if (mismatches.length > 0) {
    const [shortest] = mismatches.sort((a, b) => a.split("\n").length - b.split("\n").length);
    throw new Error(`REPLAY MISMATCH in ${mismatches.length} replays. Shortest:\n${shortest}\nEND MISMATCH`);
  }
});
