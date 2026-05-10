'use client';

import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'react';

type Props = {
  geojsonUrl: string;
  onPinClick?: (id: string) => void;
  className?: string;
};

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

export function InvestorMap({ geojsonUrl, onPinClick, className }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE_URL,
      center: [10, 45],
      zoom: 2,
      attributionControl: { compact: true },
    });
    mapRef.current = map;

    map.on('load', async () => {
      const res = await fetch(geojsonUrl);
      const fc = await res.json();

      map.addSource('investors', {
        type: 'geojson',
        data: fc,
        cluster: true,
        clusterRadius: 50,
        clusterMaxZoom: 12,
      });

      map.addLayer({
        id: 'clusters',
        type: 'circle',
        source: 'investors',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': '#3b82f6',
          'circle-radius': ['step', ['get', 'point_count'], 14, 50, 18, 200, 22, 1000, 28],
          'circle-opacity': 0.85,
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 1.5,
        },
      });

      map.addLayer({
        id: 'cluster-count',
        type: 'symbol',
        source: 'investors',
        filter: ['has', 'point_count'],
        layout: {
          'text-field': '{point_count_abbreviated}',
          'text-size': 11,
        },
        paint: { 'text-color': '#fff' },
      });

      map.addLayer({
        id: 'unclustered-point',
        type: 'circle',
        source: 'investors',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': '#3b82f6',
          'circle-radius': 5,
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 1,
        },
      });

      map.on('click', 'unclustered-point', (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const id = (f.properties as { id?: string } | undefined)?.id;
        if (id) onPinClick?.(id);
      });

      map.on('click', 'clusters', (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const coords = (f.geometry as unknown as { coordinates: [number, number] }).coordinates;
        map.easeTo({ center: coords, zoom: (map.getZoom() ?? 2) + 2 });
      });

      map.on('mouseenter', 'unclustered-point', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'unclustered-point', () => {
        map.getCanvas().style.cursor = '';
      });
      map.on('mouseenter', 'clusters', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'clusters', () => {
        map.getCanvas().style.cursor = '';
      });
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [geojsonUrl, onPinClick]);

  return <div ref={containerRef} className={className} />;
}
