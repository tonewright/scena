# Security

Two parts of Scena may meet data you do not trust: `read`, which decodes a payload in the page, and the arrays you pass to a
viewer. It is a security bug if either makes the page hang, crash or use far more memory than the data they were given.

A payload is checked as it is read, and a damaged one gives a `ScenaError`. Its size is the caller's to limit: a mesh or a
texture takes as much memory on the GPU as in the payload, and up to a third more for mip levels. A block texture with only
its largest level is stored as RGBA8 with mip levels, which takes up to eleven times its size.

**A shading is code.** Its GLSL runs on the GPU of whoever opens the page, and a slow one can freeze their browser. Do not
compile a shading from a stranger.

The playground is an example for your own machine, not a service to publish.

Report a security bug in private on GitHub: **Security**, then **Report a vulnerability**. Say what you passed, what
happened, and your browser and GPU. Attach only files you made yourself. Fixes are made on the latest commit of `main`.
