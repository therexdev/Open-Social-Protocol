# Open Social 0.15.9 — four-column Images gallery

The Images page uses four columns when its available content width is at least 1,200px. The threshold follows gallery space, including sidebar expansion/collapse. Existing three-column, two-column and phone layouts remain available below that size. The maximum is four columns.

Card row spans are also measured when a decoded image replaces descendants inside an existing card, preventing the old row height from briefly overlapping the following card.

Production Chromium checks with actual image decoding and mocked read-only services:

| Screen width | Gallery width | Columns |
| --- | --- | --- |
| 1920px | 1613px | 4 |
| 1536px | 1229px | 4 |
| 1440px | 1133px | 3 |
| 1100px | 793px | 2 |
| 760px | 752px | 2 |
| 390px | 382px | 1 |

At 1440px with the sidebar collapsed, the 1317px gallery showed four columns. There was no horizontal page overflow at any checked size. The final frame-by-frame run recorded zero card overlaps, visible loading placeholders, undecoded images, or browser page errors. Three existing MasonryFeed tests passed. Production TypeScript, Vite build and distribution smoke checks passed.

Full frontend: mainnet settings, base `/`, public URL `https://opensocial.online`. No server or contract changes. Upload the ZIP contents to the live hosting root.
