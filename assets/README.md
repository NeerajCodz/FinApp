# Finapp brand and marketing assets

This directory keeps the individual approved logo and campaign exports used by the web app, mobile app, README, and social previews. Raster images are supplied as PNG or JPEG, and scalable artwork is supplied as SVG.

## Folders

| Folder | Contents |
| --- | --- |
| [logo](logo/README.md) | Primary, transparent, admin, monochrome, and app icon logo variants |
| [banner](banner/README.md) | Web banners, GitHub README hero images, social previews, and Open Graph artwork |
| [poster](poster/README.md) | Product posters, campaign posters, and feature artwork |
| [marketing](marketing/README.md) | Social square, feed, and story graphics with preview sheets |

The root [README](../README.md) uses the selected GitHub hero and product poster. The web app uses `apps/web/public/og/finapp-open-graph.png`; its Open Graph and Twitter metadata are in `apps/web/app/layout.tsx`.

Individual raster and vector files are kept in their original exported formats. Duplicate ZIP bundles are omitted so the repository does not store the same images twice.
