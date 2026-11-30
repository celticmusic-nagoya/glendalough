# Noto Serif JP distribution review

This directory preserves the upstream Google Fonts OFL and metadata used to audit the experimental home-page subset. No font binary is included in this change.

- Google Fonts source snapshot: https://github.com/google/fonts/tree/5026800714d07231937d92eb4cceabf06e05d74e/ofl/notoserifjp
- OFL.txt blob: 94d1bf7b52481343e2983fb7751e8b7abe1ea07b
- METADATA.pb blob: 7edb1f7329ef2640b501745215df0f3e48ee8149
- Upstream source recorded in METADATA.pb: notofonts/noto-cjk at 985fa52c81c1d6692ccdd82bc3656e8fb932fd89.
- Google Fonts CSS API: https://developers.google.com/fonts/docs/css2

The license is SIL OFL 1.1. Preserve the original license and actual embedded copyright/version names when assessing any redistribution. Do not infer binary identity from upstream metadata alone. The existing test requests only public page characters and keeps the downloaded subset in a temporary runner directory. The release gate checks the actual WOFF2 hash, embedded names, cmap coverage and required weight instances; it emits a receipt, not a published font. The original Google Fonts fallback remains available in the experimental alias.

Production adoption requires a reproducible pinned binary/source decision, license/name review, pixel and typography comparison, full browser regression and repeated comparative performance measurements. No arbitrary input is sent to the font-generation endpoint. No real form submissions are made.
