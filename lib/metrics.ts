// One definition per shared number: its name and what it counts. Every page that shows one of these uses <Metric>, which
// takes the label and tooltip from here and tags the value so tests/pages.test.mjs can check that pages agree.
export const METRICS = {
  cash_received: { label: 'Cash received before the fest', def: 'Verified receipts plus TDS withheld, minus refunds, received by this date and before the fest starts. Simulated payments.' },
  forecast_cash: { label: 'Forecast cash before the fest', def: 'Receipts so far, plus signed but unpaid cash, plus open deals weighted by their chance of closing and paying in time.' },
  plan_pace: { label: 'Cash against plan to date', def: 'Cash received so far as a share of what the 2026 Base plan expects by the same number of days before the fest.' },
  week_pace: { label: 'Last 7 days against weekly need', def: 'Cash received in the last 7 days as a share of the weekly amount still needed to reach the 2026 Base plan.' },
  signed_goal: { label: 'Received against 70% of signed cash', def: 'Cash received as a share of the 70% of signed cash that is expected to arrive before the fest.' },
  deals_signed: { label: 'Deals signed', def: 'Partnerships whose latest stage is confirmed, as of this date. The season ended at 24.' },
  deals_target: { label: 'Deals target', def: 'The partnership target in force on this date.' },
  qualified: { label: 'Qualified brands', def: 'Every brand whose latest status is qualified on this date, however recently.' },
  brands_contacted: { label: 'Brands contacted', def: 'Every brand with a first touch (outreach, introduction or web enquiry) by this date, warm and cold.' },
  days_left: { label: 'Days to the fest', def: 'Days from this date to 12 Apr 2025.' },
} as const;
export type MetricId = keyof typeof METRICS;
