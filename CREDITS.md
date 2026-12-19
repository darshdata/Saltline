# 3D Model Credits & Asset Guide

SALTLINE includes a full `GLTFLoader` + `DRACOLoader` + `MeshoptDecoder` pipeline driven by `public/assets/cars/manifest.json`. If a `.glb` file is not present locally, the game automatically falls back to its sculpted procedural sports-car geometry with zero 404 console errors.

## Where to Drop External `.glb` Models

Place downloaded `.glb` files in `public/assets/cars/` and map them inside `public/assets/cars/manifest.json`:

| Slot ID | Car Class | Expected Filename | Suggested CC0 / CC-BY Sources |
| --- | --- | --- | --- |
| `bmw_m4` | Compact Sports Coupe / Roadster | `public/assets/cars/roadster.glb` | Sketchfab (CC-BY downloadable), Poly Pizza, Kenney, Quaternius |
| `porsche_911` | GT Coupe | `public/assets/cars/gt_coupe.glb` | Sketchfab (CC-BY downloadable), Poly Pizza, Kenney, Quaternius |
| `audi_r8` | Mid-Engine Supercar | `public/assets/cars/supercar.glb` | Sketchfab (CC-BY downloadable), Poly Pizza, Kenney, Quaternius |

## License & Attribution Log

Fill in each row when you add a downloaded model:

| File | Model Title | Author | License | Source URL |
| --- | --- | --- | --- | --- |
| `roadster.glb` | *Fallback procedural coupe active* | SALTLINE | Original / Procedural | — |
| `gt_coupe.glb` | *Fallback procedural coupe active* | SALTLINE | Original / Procedural | — |
| `supercar.glb` | *Fallback procedural coupe active* | SALTLINE | Original / Procedural | — |
