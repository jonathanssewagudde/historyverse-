# Base map

`countries.json`, `lakes.json` and `rivers.json` are present-day outlines from
[Natural Earth](https://www.naturalearthdata.com/) 1:50m (public domain), for orientation only.
They say nothing about historical borders. Made with mapshaper 0.6.102:

```bash
mapshaper ne_50m_admin_0_countries.shp -filter 'NAME!="Antarctica"' -each 'name=NAME_EN||NAME' -filter-fields name -simplify 55% keep-shapes -o countries.json format=geojson precision=0.01
mapshaper ne_50m_lakes.shp -filter 'scalerank<=3' -filter-fields name -o lakes.json format=geojson precision=0.01
mapshaper ne_50m_rivers_lake_centerlines.shp -filter 'scalerank<=5' -filter-fields name -simplify 60% -o rivers.json format=geojson precision=0.01
```

`vendor/` holds MapLibre's worker, copied from `node_modules` before each build (not committed).
