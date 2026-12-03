import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../../components/toast";
import { session } from "../../lib/api";
import { clearWalletCache, type WalletSummary } from "./wallet-api";
import { WalletActionPreview, WalletGateBanner } from "./WalletNotice";
import { WalletPage } from "./WalletPage";

function makeWallet(balance: number): WalletSummary {
  return {
    balance,
    minRequired: 50,
    eligible: balance >= 50,
    shortfall: Math.max(0, 50 - balance),
    totalRecharged: 100,
    totalFeesPaid: 10,
    demoEnabled: true,
    settings: {
      minBalance: 50,
      rideFeePercent: 8,
      rideFeeMin: 5,
      rideFeeMax: 15,
      carpoolLockFee: 30,
      carpoolMonthlyPercent: 5,
      foodFeePercent: 10,
      foodFeeMin: 5,
      serviceFeePercent: 10,
      serviceFeeMin: 5,
      serviceFeeMax: 20,
      lateCancelPenalty: 20,
      lateCancelUserShare: 10,
      demoEnabled: true,
    },
    transactions: [],
    topupRequests: [],
  };
}

describe("UniGo Wallet UI", () => {
  beforeEach(() => {
    clearWalletCache();
    vi.restoreAllMocks();
    session.signIn({
      user: { id: "u1", email: "u1@test.edu", role: "USER", studentVerificationStatus: "VERIFIED" },
      accessToken: "token",
      accessTokenExpiresAt: new Date(Date.now() + 600_000).toISOString(),
    });
  });

  it("shows low balance warning below ৳50 and updates balance on Demo +৳20 / -৳20", async () => {
    let current = makeWallet(30);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/wallet") && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.endsWith("/wallet/demo-adjust")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { action: "ADD" | "SUBTRACT" };
        current = makeWallet(body.action === "ADD" ? current.balance + 20 : Math.max(0, current.balance - 20));
        return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter>
          <WalletPage />
          <WalletGateBanner />
          <WalletActionPreview sector="RIDE" role="GIVER" amount={100} />
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText(/Low Balance \(Need .*50\)/i)).toBeInTheDocument();
    expect(screen.getByText(/UniGo Platform Fee/i, { selector: "span" })).toBeInTheDocument();

    const user = userEvent.setup();
    const plusButtons = screen.getAllByRole("button", { name: /৳20/i });
    const addBtn = plusButtons.find((btn) => btn.className.includes("demoPlus"))!;
    await user.click(addBtn);

    await waitFor(() => {
      expect(screen.getByText(/Active \(Min .*50 OK\)/i)).toBeInTheDocument();
    });

    const subBtn = plusButtons.find((btn) => btn.className.includes("demoMinus"))!;
    await user.click(subBtn);

    await waitFor(() => {
      expect(screen.getByText(/Low Balance \(Need .*50\)/i)).toBeInTheDocument();
    });
  });

  it("supports paginated and month/date-filtered wallet transactions", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/wallet")) {
        return new Response(JSON.stringify(makeWallet(100)), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.includes("/wallet/transactions")) {
        const parsed = new URL(url, "http://localhost");
        const page = Number(parsed.searchParams.get("page") ?? "1");
        const month = parsed.searchParams.get("month");
        const items = month === "2026-11"
          ? [
              {
                id: "tx-nov",
                type: "TOPUP",
                amount: 200,
                balanceBefore: 0,
                balanceAfter: 200,
                activityId: null,
                sector: null,
                note: "November topup",
                createdAt: "2026-11-15T10:00:00.000Z",
              },
            ]
          : [
              {
                id: `tx-${page}`,
                type: "PLATFORM_FEE",
                amount: -8,
                balanceBefore: 108,
                balanceAfter: 100,
                activityId: null,
                sector: "RIDE",
                note: `Page ${page} Ride fee`,
                createdAt: "2026-12-03T10:00:00.000Z",
              },
            ];
        return new Response(
          JSON.stringify({
            items,
            total: month === "2026-11" ? 1 : 12,
            page,
            pageSize: 8,
            totalPages: month === "2026-11" ? 1 : 2,
            hasMore: month !== "2026-11" && page < 2,
            summary: { totalCredits: month === "2026-11" ? 200 : 0, totalDebits: month === "2026-11" ? 0 : 16 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter>
          <WalletPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText("Page 1 Ride fee")).toBeInTheDocument();
    expect(screen.getByText(/12 transactions/i)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Next/i }));
    expect(await screen.findByText("Page 2 Ride fee")).toBeInTheDocument();

    const monthInput = screen.getByLabelText("Month");
    await user.type(monthInput, "2026-11");
    expect(await screen.findByText("November topup")).toBeInTheDocument();
  });
});
