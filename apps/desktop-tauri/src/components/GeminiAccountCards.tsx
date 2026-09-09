import type { GeminiAccountStatus } from "../types/bridge";

interface GeminiAccountCardsProps {
  accounts: GeminiAccountStatus[];
  isRefreshing?: boolean;
}

function accountLabel(account: GeminiAccountStatus): string {
  return account.account === "gemini-b" ? "Gemini B" : "Gemini A";
}

function formatModel(model: string): string {
  if (!model) return "暂不可读取";
  return model
    .replace(/^gemini-/i, "Gemini ")
    .replace(/(^|[-_ ])([a-z])/g, (_, prefix: string, letter: string) => `${prefix}${letter.toUpperCase()}`);
}

function formatBalance(value: GeminiAccountStatus["remainingCredit"]): string {
  if (value === null || value === "UNAVAILABLE") return "暂不可读取";
  if (typeof value === "number" && Number.isFinite(value)) return `$${value.toFixed(2)}`;
  return String(value);
}

function formatLatency(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "暂不可读取" : `${value} ms`;
}

function formatCheckedAt(value: string): string {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return value || "暂不可读取";
  return new Date(parsed).toLocaleString("zh-CN", { hour12: false });
}

function GeminiAccountCard({
  account,
  isRefreshing,
}: {
  account: GeminiAccountStatus;
  isRefreshing: boolean;
}) {
  const available = account.available && !account.error;
  return (
    <article
      className={`menu-card menu-card--with-details gemini-account-card${
        available ? "" : " gemini-account-card--error"
      }${isRefreshing ? " menu-card--refreshing" : ""}`}
      aria-busy={isRefreshing}
      data-account={account.account}
    >
      <header className="menu-card__header">
        <div className="menu-card__title-row">
          <span className="menu-card__name">{accountLabel(account)}</span>
          <span className={`gemini-account-card__status${available ? " gemini-account-card__status--ok" : ""}`}>
            <span aria-hidden>●</span> 状态：{available ? "可用" : "不可用"}
          </span>
        </div>
        <div className="menu-card__subtitle-row">
          <span className="menu-card__subtitle">账户：{account.displayName}</span>
        </div>
      </header>

      <div className="gemini-account-card__grid">
        <div>
          <span>模型</span>
          <strong>{formatModel(account.model)}</strong>
        </div>
        <div>
          <span>余额</span>
          <strong>{formatBalance(account.remainingCredit)}</strong>
        </div>
        <div>
          <span>响应延迟</span>
          <strong>{formatLatency(account.responseLatencyMs)}</strong>
        </div>
        <div>
          <span>最近检查</span>
          <strong>{formatCheckedAt(account.lastCheckedAt)}</strong>
        </div>
        <div className="gemini-account-card__wide">
          <span>路由类型</span>
          <strong>{account.route || "暂不可读取"}</strong>
        </div>
        <div className="gemini-account-card__wide">
          <span>计费来源</span>
          <strong>{account.billingSource || "暂不可读取"}</strong>
        </div>
      </div>

      {account.error && <div className="gemini-account-card__error">{account.error}</div>}
    </article>
  );
}

export default function GeminiAccountCards({ accounts, isRefreshing = false }: GeminiAccountCardsProps) {
  const ordered = ["gemini-a", "gemini-b"]
    .map((id) => accounts.find((account) => account.account === id))
    .filter((account): account is GeminiAccountStatus => account !== undefined);
  if (ordered.length === 0) return null;

  return (
    <section className="gemini-account-cards" aria-label="Gemini API 账户">
      {ordered.map((account, index) => (
        <div key={account.account}>
          {index > 0 && <div className="menu-stack__sep" />}
          <GeminiAccountCard account={account} isRefreshing={isRefreshing} />
        </div>
      ))}
    </section>
  );
}
