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
    expect(screen.getByText(/UniGo Platform Fee/i)).toBeInTheDocument();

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
});
