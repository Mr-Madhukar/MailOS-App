"use client";

import { Receipt, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "~/trpc/client";
import { SkeletonList } from "~/components/app/skeleton-list";

/** Finance Ledger panel populated by Vision OCR / PDF attachment extraction. */
export function FinanceLedgerPanel() {
  const utils = trpc.useUtils();
  const query = trpc.finance.listInvoices.useQuery({ limit: 50 }, { staleTime: 60_000 });

  const remove = trpc.finance.deleteInvoice.useMutation({
    onSuccess: async () => {
      await utils.finance.listInvoices.invalidate();
      toast.success("Invoice entry removed");
    },
    onError: (e) => toast.error(e.message),
  });

  const invoices = query.data?.invoices ?? [];

  const renderBody = () => {
    if (query.isLoading) return <SkeletonList count={2} />;
    if (invoices.length === 0) {
      return (
        <output className="mailos-empty-panel" style={{ display: "block" }}>
          <p style={{ margin: 0, fontSize: 13 }}>
            No extracted invoices yet. Click <strong>Ask AI</strong> on a scanned PDF or receipt
            image attachment inside Inbox to populate this ledger.
          </p>
        </output>
      );
    }

    return (
      <div className="mailos-ai-table-wrap">
        <table className="mailos-ai-table">
          <thead>
            <tr>
              <th>Vendor</th>
              <th>Invoice #</th>
              <th>Amount</th>
              <th>Due</th>
              <th>File</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {invoices.map((inv) => (
              <tr key={inv.id}>
                <td>{inv.vendor}</td>
                <td className="mailos-mono-tag">{inv.invoiceNumber ?? "—"}</td>
                <td>
                  {inv.totalAmount !== null
                    ? `${inv.currency} ${inv.totalAmount.toFixed(2)}`
                    : "—"}
                </td>
                <td>
                  {inv.dueDate ? new Date(inv.dueDate).toLocaleDateString() : "—"}
                </td>
                <td className="mailos-mono-tag">{inv.filename}</td>
                <td>
                  <button
                    type="button"
                    className="mailos-app-iconbtn"
                    aria-label={`Delete invoice ${inv.vendor}`}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate({ id: inv.id })}
                  >
                    <Trash2 size={12} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <section className="mailos-ai-usage-panel">
      <div className="mailos-ai-panel-head">
        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <Receipt size={14} style={{ color: "var(--mailos-status-emerald)" }} aria-hidden="true" />
          <h2 className="mailos-ai-panel-title">Finance Ledger (Vision OCR)</h2>
        </div>
        <span className="mailos-rule-count">{invoices.length} records</span>
      </div>
      {renderBody()}
    </section>
  );
}
