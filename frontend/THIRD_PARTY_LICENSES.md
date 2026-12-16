# Frontend third-party packages

| Package | Version | License | Purpose |
| --- | --- | --- | --- |
| `@xyflow/react` | 12.12.0 | MIT | Lazy-loaded read-only production/shipment progress canvas; React >=17 peers include React 19 |
| `@dagrejs/dagre` | 3.1.3 | MIT | Flat directed automatic layout for explicit business relationships |
| `lucide-react` | 1.41.0 | ISC | Shared interface and status icons |
| `apexcharts` | 4.5.0 | MIT (verified version LICENSE) | TailAdmin-derived bar/area/coverage charts, lazy-loaded only by the sales module |
| `react-apexcharts` | 1.7.0 | MIT | Upstream chart renderer used by TailAdmin; React >=0.13 / ApexCharts >=4 peers |
| `@radix-ui/react-popover` | 1.3.1 | MIT | Sales settings, object picker and multi-period picker; outside-click/Escape dismissal, focus return and collision handling through existing Radix family |

Versions are pinned in `package.json`; the package manager lockfile remains authoritative for resolved artifacts.

## TailAdmin module layout and styles (source adaptation)

- Source: https://github.com/TailAdmin/free-react-tailwind-admin-dashboard/tree/486ed748b21e032a4432effeca4ef3684fa223d3
- Upstream files: `src/index.css`, `src/pages/main/dashboard/ecommerce/index.tsx`, and its `components/metrics/metric-card.tsx`, `components/monthly-sales-chart/index.tsx`, `components/statistics-chart/index.tsx`.
- Consumers: `SalesWorkspace.module.css`, `SalesReports.module.css`, `SalesReportCharts.tsx`, `SalesQuantityChart.tsx` and `SalesReportsPage.tsx`.
- Adaptation: 12-column 7/5 dashboard layout, white rounded chart cards, metric icon/title/value composition, brand colors and spacing translated from Tailwind to scoped CSS Modules. The refinement uses TailAdmin's actual ApexCharts renderer and monthly-sales/statistics-chart options; `components/monthly-target/index.tsx` supplies the semicircular gauge, which displays real report coverage rather than a sales target. Uses existing React, Lucide and form controls. The older daily-detail ProductTrendChart stays compatible; no Tailwind, map, calendar or other template application is installed. Demo values, fixed chart axes, target growth and financial metrics are excluded. Shopify interaction documentation and Metabase report examples are references only; their source code is not copied.
- Chart versions are pinned to verified MIT releases instead of inheriting the current upstream semver range. No automatic upgrade to later licensing terms. The chart renderer is a separate lazy chunk to avoid adding its cost to unrelated routes.

### Outfit font

`public/fonts/outfit/Outfit-Variable.ttf` is the official Outfit variable font used by TailAdmin, obtained from https://github.com/google/fonts/tree/main/ofl/outfit. SIL Open Font License 1.1 and copyright notice are retained in `public/fonts/outfit/OFL.txt`. It is self-hosted and scoped to SalesWorkspace, with system Chinese fallbacks. No Google Fonts request is made by the page.

MIT License

Copyright (c) 2023 TailAdmin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


## PC sales calendar and colour scales (2026-12-03)

- `@uiw/react-heat-map` **2.3.5**, https://github.com/uiwjs/react-heat-map, MIT. The actual SVG weekly grid, date labels and calendar rendering are used by lazy-loaded `SalesCalendar.tsx`. `rectRender` adds business-specific missing/zero/partial/outside states, focus, keyboard activation and daily drill-in. The package is 122,663 bytes unpacked; its own published CSS is scoped by the upstream class. Existing React 19 and Babel runtime satisfy its peer range; no other calendar engine or UI library is added.
- Radix Colors **3.0.0** (MIT), https://github.com/radix-ui/colors. The published `slate.css`, `blue.css`, `orange.css` and `violet.css` scales supply explicit module-local sRGB values: slate 2/3/6/11/12 for surfaces/borders/text, blue 3/4/7/9/11/12 for selection/sales, orange 3/4/7/9/11 for returns, violet 9 for reasons. No runtime colour dependency or global `:root` injection. Source assets are retained in the task's external reference directory.
- Carbon categorical colours are a visual reference for multiple stable entities; Primer/shadcn remain visual references only. Existing TailAdmin layout/renderer and its attribution above remain. The old semi-gauge is replaced on the report overview by separate sales/return publication coverage bars. No demo or financial values are imported.

### uiw/react-heat-map licence

MIT License

Copyright (c) 2021 uiw

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


### Radix Colors licence

MIT License

Copyright (c) 2021-2022 Modulz
Copyright (c) 2022-Present WorkOS

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


### Chart purposes and colour-only calendar refinement

The same pinned ApexCharts renderer now uses its documented donut configuration for 2–6 return-reason categories; the visible percentages come from the server-provided `share_of_observed_returns`. Larger reason sets retain the existing quantity bars, and observed zero has no decorative donut. Period comparisons reuse the existing grouped column chart. Low-sales and return rankings use ordered quantities to keep real zero readable. Calendar cells use the already installed Design System Radix Tooltip and Dialog for pointer/keyboard details; no new dependency, upstream fork or whole-site theme is introduced.


### D3 calendar interaction and dynamic color scales

The existing uiw year calendar now uses d3-drag 3.0.0 / d3-selection 3.0.0 for pointer gestures and d3-scale 4.0.2 / d3-interpolate 3.0.1 for continuous distribution and quantity colors. Existing D3 transitive versions are reused as explicit dependencies; no additional chart renderer or theme is introduced. Drag endpoints map to one continuous business-date interval; the backend remains the quantity authority. Type packages are development-only.

#### d3-scale licence

Copyright 2010-2021 Mike Bostock

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.


#### d3-interpolate licence

Copyright 2010-2021 Mike Bostock

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.


#### d3-drag licence

Copyright 2010-2021 Mike Bostock

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.


#### d3-selection licence

Copyright 2010-2021 Mike Bostock

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.



### Compact sales cards and ranking markers

The existing pinned ApexCharts 4.5.0 (licence above) is reused for horizontal sales ranking with baseline markers and quantity-only card sparklines. Configuration is adapted from the same-version upstream examples: [bar with markers](https://github.com/apexcharts/apexcharts.js/blob/v4.5.0/samples/vanilla-js/bar/bar-with-markers.html) and [basic sparklines](https://github.com/apexcharts/apexcharts.js/blob/v4.5.0/samples/vanilla-js/sparklines/sparklines.html). Website documentation was checked for layout selection; no new renderer, current-version upgrade, financial sample fields or live third-party requests are added. Unknown quantities stay null and details retain all comparison periods and stable object IDs.
