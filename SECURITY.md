# Security

Use **Security → Report a vulnerability** on GitHub to report problems privately.
If the button is unavailable, follow
[Tonewright’s reporting instructions](https://github.com/tonewright/.github/blob/main/SECURITY.md) to request a private contact.
Include the input, observed behaviour, browser and GPU. Attach only files you made yourself.
Maintainers address fixes on `main`.

## Model data

Report hangs, crashes or disproportionate memory use when `read` decodes a payload or
the viewer processes input arrays. The reader reports malformed payloads with `ScenaError`.

Limit input sizes before loading. Allow for GPU storage and mip levels. A block-compressed
texture supplied with only its largest level expands to RGBA8 with mipmaps and can use
about eleven times the original storage.

## Shaders and playground

Run only trusted GLSL. Shadings execute on the visitor’s GPU and can freeze the browser.
Keep the playground local. Its development server serves models from `local/`.
