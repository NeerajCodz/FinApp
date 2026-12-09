# Finapp brand and marketing assets

This directory keeps the individual approved logo and campaign exports used by the web app, mobile app, README, and social previews. Raster images are supplied as PNG or JPEG, and scalable artwork is supplied as SVG.

## Folders

| Folder                           | Contents                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------- |
| [logo](logo/README.md)           | Primary, transparent, admin, monochrome, and app icon logo variants             |
| [banner](banner/README.md)       | Web banners, GitHub README hero images, social previews, and Open Graph artwork |
| [poster](poster/README.md)       | Product posters, campaign posters, and feature artwork                          |
| [marketing](marketing/README.md) | Social square, feed, and story graphics with preview sheets                     |

The root [README](../README.md) uses the selected GitHub hero and product poster. The web app uses `apps/web/public/og/finapp-open-graph.png`; its Open Graph and Twitter metadata are in `apps/web/app/layout.tsx`.

Individual raster and vector files are kept in their original exported formats. Duplicate ZIP bundles are omitted so the repository does not store the same images twice.

[`manifest.json`](manifest.json) catalogs all 75 source artboards by category, name, dimensions, and design type. The source Space exposed 20 artboards as individual PNG/SVG files; the other 55 are only available inside ZIP archive links. Those ZIP bundles are omitted, so the remaining artboards need to be re-exported individually before they can be added here.
