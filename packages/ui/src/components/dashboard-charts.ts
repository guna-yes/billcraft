import { html, svg } from 'lit';
import { formatCurrency } from '@guna-yes/billcraft-core';

export interface PieSegment {
  label: string;
  value: number;
  color: string;
}

export function renderPieChart(
  title: string,
  segments: PieSegment[],
  formatValue: (v: number) => string,
) {
  const nonZero = segments.filter((s) => s.value > 0);
  const total = nonZero.reduce((sum, s) => sum + s.value, 0);

  const cx = 70;
  const cy = 70;
  const r = 54;
  const circumference = 2 * Math.PI * r;

  let offset = 0;
  const arcs = nonZero.map((seg) => {
    const dash = total > 0 ? (seg.value / total) * circumference : 0;
    const arc = svg`
      <circle
        cx=${cx}
        cy=${cy}
        r=${r}
        fill="transparent"
        stroke=${seg.color}
        stroke-width="22"
        stroke-dasharray="${dash} ${circumference - dash}"
        stroke-dashoffset=${-offset}
        transform="rotate(-90 ${cx} ${cy})"
      >
        <title>${seg.label}: ${formatValue(seg.value)}</title>
      </circle>
    `;
    offset += dash;
    return arc;
  });

  return html`
    <div class="card">
      <h3>${title}</h3>
      <div class="row" style="gap:18px;align-items:center">
        <svg width="140" height="140" viewBox="0 0 140 140" aria-label=${title}>
          <circle
            cx=${cx}
            cy=${cy}
            r=${r}
            fill="transparent"
            stroke="#e2e8f0"
            stroke-width="22"
          />
          ${arcs}
          <text
            x=${cx}
            y=${cy + 4}
            text-anchor="middle"
            font-size="11"
            font-weight="700"
            fill="#0f172a"
          >
            ${total > 0 ? formatValue(total) : 'No data'}
          </text>
        </svg>
        <div style="flex:1;min-width:140px">
          ${segments.map((s) => {
            const pct = total > 0 ? ((s.value / total) * 100).toFixed(0) : '0';
            return html`
              <div
                class="between"
                style="font-size:0.82rem;margin-bottom:5px;gap:8px"
              >
                <span class="row" style="gap:6px">
                  <span
                    style="width:10px;height:10px;border-radius:3px;background:${s.color};display:inline-block"
                  ></span>
                  ${s.label}
                </span>
                <strong>${formatValue(s.value)} (${pct}%)</strong>
              </div>
            `;
          })}
        </div>
      </div>
    </div>
  `;
}

export function renderMonthlyBarChart(
  title: string,
  dailyTrend: Array<{ date: string; billed: number; collected: number }>,
  currency: string,
) {
  const monthMap = new Map<string, { billed: number; collected: number }>();
  for (const d of dailyTrend) {
    const month = d.date.slice(0, 7);
    const cur = monthMap.get(month) ?? { billed: 0, collected: 0 };
    cur.billed += d.billed;
    cur.collected += d.collected;
    monthMap.set(month, cur);
  }

  const months = [...monthMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12);

  if (months.length === 0) {
    return html`
      <div class="card">
        <h3>${title}</h3>
        <div class="muted">No billing or payment activity in this date range.</div>
      </div>
    `;
  }

  const maxVal = Math.max(
    1,
    ...months.flatMap(([, v]) => [v.billed, v.collected]),
  );
  const chartHeight = 150;
  const groupWidth = 64;
  const svgWidth = Math.max(360, months.length * groupWidth + 40);

  return html`
    <div class="card">
      <div class="between" style="margin-bottom:10px">
        <h3 style="margin:0">${title}</h3>
        <div class="row" style="font-size:0.8rem">
          <span class="row" style="gap:5px">
            <span
              style="width:10px;height:10px;background:#2563eb;display:inline-block;border-radius:2px"
            ></span>
            Billed
          </span>
          <span class="row" style="gap:5px">
            <span
              style="width:10px;height:10px;background:#16a34a;display:inline-block;border-radius:2px"
            ></span>
            Collected
          </span>
        </div>
      </div>
      <div style="width:100%;overflow-x:auto">
        <svg
          style="max-width:100%;height:auto;display:block"
          width=${svgWidth}
          height=${chartHeight + 36}
          viewBox="0 0 ${svgWidth} ${chartHeight + 36}"
        >
          <line
            x1="20"
            y1=${chartHeight}
            x2=${svgWidth - 10}
            y2=${chartHeight}
            stroke="#cbd5e1"
          />
          ${months.map(([month, val], idx) => {
            const x = 30 + idx * groupWidth;
            const billedH = Math.round((val.billed / maxVal) * (chartHeight - 20));
            const collH = Math.round((val.collected / maxVal) * (chartHeight - 20));
            return svg`
              <g>
                <rect
                  x=${x}
                  y=${chartHeight - billedH}
                  width="18"
                  height=${billedH}
                  rx="3"
                  fill="#2563eb"
                >
                  <title>${month} Billed: ${formatCurrency(val.billed, currency)}</title>
                </rect>
                <rect
                  x=${x + 21}
                  y=${chartHeight - collH}
                  width="18"
                  height=${collH}
                  rx="3"
                  fill="#16a34a"
                >
                  <title>${month} Collected: ${formatCurrency(val.collected, currency)}</title>
                </rect>
                <text
                  x=${x + 19}
                  y=${chartHeight + 16}
                  text-anchor="middle"
                  font-size="10"
                  fill="#64748b"
                >
                  ${month}
                </text>
              </g>
            `;
          })}
        </svg>
      </div>
    </div>
  `;
}
