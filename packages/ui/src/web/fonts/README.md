# FinApp web fonts

The Next.js apps load these variable fonts with `next/font/local`. CI and deployment builds use
the files in this directory.

The fonts are from [Google Fonts revision 1179807](https://github.com/google/fonts/tree/1179807583d55291a13604e30b6affd988d08bb4/ofl).
To update them, download the variable TTF and matching OFL license from the indicated directory,
then convert the TTF to WOFF2 with FontTools and Brotli. Keep the complete character map and
variation axes, and check that the declared font weights still match the files.

| Family                | Directory      | Upstream file                        |
| --------------------- | -------------- | ------------------------------------ |
| Manrope               | `manrope`      | `Manrope[wght].ttf`                  |
| Space Grotesk         | `spacegrotesk` | `SpaceGrotesk[wght].ttf`             |
| Source Serif 4        | `sourceserif4` | `SourceSerif4[opsz,wght].ttf`        |
| Source Serif 4 italic | `sourceserif4` | `SourceSerif4-Italic[opsz,wght].ttf` |
