import { css } from 'lit';

export const billcraftStyles = css`
  :host {
    --bc-primary: #2563eb;
    --bc-primary-hover: #1d4ed8;
    --bc-bg: #f8fafc;
    --bc-surface: #ffffff;
    --bc-border: #e2e8f0;
    --bc-text: #0f172a;
    --bc-muted: #64748b;
    --bc-success: #16a34a;
    --bc-warning: #d97706;
    --bc-danger: #dc2626;
    --bc-radius: 10px;
    display: block;
    width: 100%;
    max-width: 100%;
    overflow-x: hidden;
    font-family: Inter, system-ui, -apple-system, sans-serif;
    color: var(--bc-text);
    background: var(--bc-bg);
    box-sizing: border-box;
  }

  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  .shell {
    width: 100%;
    max-width: 1180px;
    margin: 0 auto;
    padding: 16px;
    overflow-x: hidden;
  }

  .topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 16px;
  }

  .brand {
    font-size: 1.15rem;
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    background: var(--bc-surface);
    padding: 4px;
    border-radius: var(--bc-radius);
    border: 1px solid var(--bc-border);
  }

  .tab {
    border: none;
    background: transparent;
    padding: 7px 13px;
    border-radius: 7px;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--bc-muted);
    cursor: pointer;
    text-align: center;
  }

  .tab.active {
    background: var(--bc-primary);
    color: #fff;
  }

  .card {
    background: var(--bc-surface);
    border: 1px solid var(--bc-border);
    border-radius: var(--bc-radius);
    padding: 16px;
    margin-bottom: 16px;
    max-width: 100%;
  }

  .grid-4 {
    margin-bottom: 16px;
  }

  .grid-4 > .card {
    margin-bottom: 0;
  }

  .kpi-card {
    cursor: pointer;
    transition: border-color 0.15s, box-shadow 0.15s;
  }

  .kpi-card:hover {
    border-color: var(--bc-primary);
  }

  .kpi-card.active {
    border-color: var(--bc-primary);
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.15);
  }

  .grid-4 {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 12px;
    margin-bottom: 16px;
  }

  .grid-2 {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 12px;
  }

  .kpi-label {
    font-size: 0.78rem;
    color: var(--bc-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .kpi-val {
    font-size: 1.45rem;
    font-weight: 700;
    margin-top: 4px;
  }

  .kpi-sub {
    font-size: 0.8rem;
    color: var(--bc-muted);
    margin-top: 4px;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .between {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  h2,
  h3 {
    margin: 0 0 10px;
    font-size: 1.05rem;
  }

  button,
  .btn {
    border: 1px solid var(--bc-border);
    background: var(--bc-surface);
    color: var(--bc-text);
    padding: 7px 12px;
    border-radius: 7px;
    font-size: 0.85rem;
    font-weight: 500;
    cursor: pointer;
  }

  button.primary {
    background: var(--bc-primary);
    border-color: var(--bc-primary);
    color: #fff;
  }

  a.btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
  }

  .btn.primary {
    background: var(--bc-primary);
    border-color: var(--bc-primary);
    color: #fff;
  }

  button.whatsapp {
    background: #0b7a4b;
    border-color: #0b7a4b;
    color: #fff;
  }

  button.whatsapp:hover {
    background: #096340;
  }

  :focus-visible {
    outline: 2px solid var(--bc-primary);
    outline-offset: 2px;
  }

  button.primary:hover {
    background: var(--bc-primary-hover);
  }

  button.success {
    background: var(--bc-success);
    border-color: var(--bc-success);
    color: #fff;
  }

  button.danger {
    background: var(--bc-danger);
    border-color: var(--bc-danger);
    color: #fff;
  }

  button.danger-soft {
    background: #fef2f2;
    border-color: #fecaca;
    color: var(--bc-danger);
  }

  button.danger-soft:hover {
    background: #fee2e2;
  }

  .btn-group {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  button:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  input,
  select,
  textarea {
    width: 100%;
    max-width: 100%;
    min-width: 0;
    padding: 7px 10px;
    border: 1px solid var(--bc-border);
    border-radius: 7px;
    font-size: 0.875rem;
    font-family: inherit;
    background: #fff;
    color: var(--bc-text);
  }

  label.field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.8rem;
    font-weight: 500;
    color: var(--bc-muted);
    min-width: 0;
  }

  label.check {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.875rem;
    cursor: pointer;
  }

  label.check input {
    width: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.875rem;
  }

  th,
  td {
    text-align: left;
    padding: 9px 8px;
    border-bottom: 1px solid var(--bc-border);
  }

  th {
    font-size: 0.76rem;
    text-transform: uppercase;
    color: var(--bc-muted);
    letter-spacing: 0.03em;
  }

  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  table.clickable tbody tr {
    cursor: pointer;
  }

  table.clickable tbody tr:hover {
    background: var(--bc-bg);
  }

  .badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.72rem;
    font-weight: 600;
    text-transform: uppercase;
    background: #e2e8f0;
    color: #334155;
  }

  .badge.draft {
    background: #f1f5f9;
    color: #475569;
  }
  .badge.accepted,
  .badge.paid {
    background: #dcfce7;
    color: #166534;
  }
  .badge.partially_paid,
  .badge.sent {
    background: #fef3c7;
    color: #92400e;
  }
  .badge.converted,
  .badge.finalized {
    background: #dbeafe;
    color: #1e40af;
  }
  .badge.expired {
    background: #ffedd5;
    color: #9a3412;
  }
  .badge.void,
  .badge.rejected {
    background: #fee2e2;
    color: #991b1b;
  }

  .alert {
    padding: 10px 12px;
    border-radius: 8px;
    font-size: 0.85rem;
    margin-bottom: 12px;
  }

  .alert.error {
    background: #fef2f2;
    border: 1px solid #fecaca;
    color: #991b1b;
  }

  .alert.warn {
    background: #fffbeb;
    border: 1px solid #fde68a;
    color: #92400e;
  }

  .alert.ok {
    background: #f0fdf4;
    border: 1px solid #bbf7d0;
    color: #166534;
  }

  .muted {
    color: var(--bc-muted);
    font-size: 0.85rem;
  }

  .pagination-bar {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 12px;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .filters {
    display: grid;
    grid-template-columns: 2fr 1.3fr 1fr 1fr;
    gap: 12px;
    margin-bottom: 12px;
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 36px 16px;
    color: var(--bc-muted);
    font-size: 0.9rem;
    text-align: center;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 14px 0;
  }

  .prompt {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 8px;
    margin-bottom: 14px;
    padding: 12px;
    border: 1px solid var(--bc-border);
    border-radius: 8px;
    background: var(--bc-bg);
  }

  .prompt .field {
    flex: 1 1 220px;
    max-width: 320px;
  }

  button.back {
    border: none;
    background: none;
    padding: 4px 0;
    margin-bottom: 8px;
    color: var(--bc-muted);
  }

  button.back:hover {
    color: var(--bc-text);
  }

  button.nudge.ok {
    background: #f0fdf4;
    border-color: #bbf7d0;
    color: #166534;
  }

  button.nudge.warn {
    background: #fffbeb;
    border-color: #fde68a;
    color: #92400e;
  }

  .totals {
    display: grid;
    grid-template-columns: auto auto;
    justify-content: end;
    gap: 5px 20px;
    margin: 14px 8px 0;
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }

  .totals dt {
    color: var(--bc-muted);
  }

  .totals dd {
    margin: 0;
    text-align: right;
  }

  .totals .strong {
    color: var(--bc-text);
    font-size: 1rem;
    font-weight: 700;
  }

  .toast {
    position: fixed;
    left: 50%;
    bottom: 20px;
    transform: translateX(-50%);
    z-index: 110;
    width: max-content;
    max-width: calc(100vw - 32px);
    box-sizing: border-box;
    padding: 10px 16px;
    border-radius: 8px;
    background: #0f172a;
    color: #fff;
    font-size: 0.875rem;
    overflow-wrap: anywhere;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.25);
  }

  .toast[hidden] {
    display: none;
  }

  .shell.customer {
    max-width: 780px;
  }

  .shell.has-answer-bar {
    padding-bottom: 96px;
  }

  .answer-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 50;
    display: flex;
    justify-content: center;
    gap: 10px;
    padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
    background: var(--bc-surface);
    border-top: 1px solid var(--bc-border);
  }

  .answer-bar button,
  .pay-button {
    min-height: 46px;
    font-size: 0.95rem;
    font-weight: 600;
  }

  .answer-bar .danger-soft {
    flex: 0 1 140px;
  }

  .answer-bar .success {
    flex: 1 1 200px;
    max-width: 360px;
  }

  .pay-button {
    margin-top: 12px;
  }

  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }

  .touch-only {
    display: none !important;
  }

  @media (pointer: coarse) {
    .touch-only {
      display: inline-flex !important;
    }
  }

  .qr-box {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px;
    border: 1px dashed var(--bc-border);
    border-radius: 8px;
    background: #f8fafc;
  }

  .qr-box img {
    width: 110px;
    height: 110px;
  }

  .editor-lines {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .editor-line-card {
    border: 1px solid var(--bc-border);
    border-radius: 8px;
    padding: 10px;
    background: #f8fafc;
    display: grid;
    grid-template-columns: 1.2fr 2fr 0.8fr 1fr 0.8fr auto;
    gap: 8px;
    align-items: end;
  }

  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.55);
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 14px;
  }

  .modal-card {
    background: var(--bc-surface);
    border-radius: var(--bc-radius);
    width: 100%;
    max-width: 780px;
    max-height: 90vh;
    overflow-y: auto;
    padding: 16px;
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.25);
  }

  .layouts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
    gap: 14px;
  }

  .layouts[hidden] {
    display: none;
  }

  .layout {
    position: relative;
    display: flex;
    flex-direction: column;
    padding: 8px 8px 10px;
    border: 2px solid var(--bc-border);
    border-radius: 10px;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .layout .muted {
    font-size: 0.78rem;
  }

  .layout:hover {
    border-color: var(--bc-muted);
  }

  .layout:has(input:checked) {
    border-color: var(--bc-primary);
    background: color-mix(in srgb, var(--bc-primary) 6%, transparent);
  }

  .layout:has(input:focus-visible) {
    outline: 2px solid var(--bc-primary);
    outline-offset: 2px;
  }

  /* An A4 page. The space is kept while the sample is being drawn */
  .paper {
    display: block;
    aspect-ratio: 595 / 842;
    overflow: hidden;
    border: 1px solid var(--bc-border);
    border-radius: 4px;
    background: #fff;
  }

  .layout .paper {
    margin-bottom: 8px;
  }

  .paper svg {
    display: block;
    width: 100%;
    height: 100%;
  }

  .modal-card .paper {
    margin-top: 12px;
  }

  .preview-bar {
    position: sticky;
    top: -16px;
    z-index: 1;
    margin: -16px -16px 0;
    padding: 12px 16px;
    background: var(--bc-surface);
    border-bottom: 1px solid var(--bc-border);
  }

  .modal-card.narrow {
    max-width: 440px;
  }

  @media (max-width: 640px) {
    .shell {
      padding: 8px;
    }

    .card {
      padding: 12px;
      margin-bottom: 12px;
    }

    .tabs {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
    }

    .tab {
      padding: 8px 6px;
      font-size: 0.8rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .grid-4,
    .grid-2 {
      grid-template-columns: 1fr;
    }

    .qr-box {
      flex-direction: column;
      align-items: flex-start;
    }

    .pagination-bar {
      justify-content: space-between;
    }

    .pagination-bar button {
      flex: 1;
    }

    /* Comfortable to tap, and 16px stops iPhones zooming into fields */
    button,
    .btn {
      min-height: 42px;
    }

    input:not([type='checkbox']),
    select,
    textarea {
      min-height: 42px;
      font-size: 16px;
    }

    .grid-2.dates {
      grid-template-columns: 1fr 1fr;
    }

    .filters {
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .layouts {
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .filters .field:nth-child(-n + 2) {
      grid-column: 1 / -1;
    }

    .actions .whatsapp {
      flex: 1 1 100%;
    }

    .editor-line-card {
      grid-template-columns: 1fr 1fr;
    }

    .editor-line-card .span-full {
      grid-column: 1 / -1;
    }

    table.r-table thead {
      display: none;
    }

    table.r-table,
    table.r-table tbody,
    table.r-table tr,
    table.r-table td {
      display: block;
      width: 100%;
    }

    table.r-table tr {
      border: 1px solid var(--bc-border);
      border-radius: 8px;
      padding: 8px 10px;
      margin-bottom: 10px;
      background: #fff;
    }

    table.r-table td {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      text-align: right;
      padding: 5px 0;
      border-bottom: 1px solid #f1f5f9;
      font-size: 0.84rem;
    }

    table.r-table td:last-child {
      border-bottom: none;
      padding-top: 8px;
    }

    table.r-table td.cell-title {
      justify-content: flex-start;
      text-align: left;
      font-weight: 600;
      font-size: 0.92rem;
    }

    table.r-table td.cell-title .muted {
      font-weight: 400;
    }

    /* The whole card opens on tap, so the button only takes up space */
    table.clickable td.cell-action {
      display: none;
    }

    table.r-table td:not([data-label])::before {
      content: none;
    }

    table.r-table td:empty {
      display: none;
    }

    table.r-table td[data-label]::before {
      content: attr(data-label);
      font-weight: 600;
      color: var(--bc-muted);
      font-size: 0.76rem;
      text-align: left;
    }
  }
`;
