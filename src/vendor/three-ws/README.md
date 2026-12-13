# Vendored from nirholas/three.ws

These four modules are copied unchanged from `src/` of
[nirholas/three.ws](https://github.com/nirholas/three.ws) at commit `4610780`:

- `animation-retarget.js`: retargets three.ws's canonical animation clips onto any humanoid rig (Avaturn, Mixamo, Rigify and others) by correcting each bone for the target's rest pose
- `animation-canonical-rest.js`: rest pose of the rig the clips were authored on
- `glb-canonicalize.js`: maps bone names from different rigs to one canonical set
- `canonical-clip-gate.js`: the minimum share of bones a clip must reach

The clips themselves (`/animations/clips/*.json`) and the avatars (`/avatars/*.glb`)
are loaded from https://three.ws at runtime.

Licensed under the Apache License 2.0; the full text is in `LICENSE` in this
directory. Copyright nirholas and the three.ws contributors.
