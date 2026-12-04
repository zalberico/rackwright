# Rackwright

**Live: [zalberico.com/rackwright](https://zalberico.com/rackwright)**

Plan a UniFi rack in your browser: pick gear from the current catalog, and Rackwright arranges it in a 3D rack, cables it, checks ports and PoE, and prices the build.

- **Arranges for you.** Gateway and switches at the top, compute on shelves, PDU and UPS at the bottom. Non-rack gear gets toolless shelves automatically.
- **Grows the rack.** 6U Toolless Mini Rack → two stacked (12U, no device straddles the seam) → 42U floor rack.
- **Checks the build.** Free ports and their speeds, PoE budget, UPS battery outlets and runtime, rack depth, DGX Spark and Mac Studio clustering notes.
- **Cables counted for you.** Every connection gets a cable sized by distance: Premium braided, Etherlighting or standard UniFi patch cables, plus DACs for SFP+ uplinks.
- **Endpoints count too.** APs, cameras, doorbells and door access sit beside the rack and are cabled to real switch ports.
- **Shareable.** The whole build is in the URL.

## Files

| File | What it is |
|---|---|
| `index.html` | Page and styles |
| `catalog.json` | Products, racks, prices, example builds |
| `layout.js` | Pure layout, port allocation and checks (runs in Node too) |
| `scene.js` | three.js rendering |
| `app.js` | UI, state, URL sharing |

## Catalog data

Prices are US list prices with the date they were checked. Each product has `v: true` when its dimensions and ports were checked against the maker's spec page; everything else is an estimate waiting for verification. A weekly job re-checks the UniFi store and opens a pull request with changes.

Run the layout tests: `node -e "const RW=require('./layout.js'),c=require('./catalog.json');for(const p of c.presets)console.log(p.id,RW.plan(c,p.items,'auto').rack.id)"`

Not affiliated with Ubiquiti, Apple or NVIDIA. Product names belong to their owners. All 3D models are drawn from dimensions; no product photos are used.
