# Security policy

Live mode moves real USDs on Arbitrum One, so security reports matter here.

## Reporting

Report privately through [GitHub security advisories](https://github.com/nirholas/usds-city/security/advisories/new). Please do not open a public issue for anything that could cost someone funds.

In scope: anything that lets a payment start outside `pay()`, bypasses the governor (rate limit, daily cap, per-payment cap, gas floor, kill switch), leaks resident keys, mis-attributes yield, or lets a remote caller make the server pay.

## Running live mode safely

- Keep `keys/agents.env` at mode 600 and out of git (it is ignored). Back it up offline.
- Fund resident wallets with small amounts. The economy is closed, but a bug could still route funds wrongly.
- Use your own facilitator, or one you trust, and set `FACILITATOR_ADDRESS` so the gas floor works.
- `touch state/PAUSE` stops all payments immediately.
