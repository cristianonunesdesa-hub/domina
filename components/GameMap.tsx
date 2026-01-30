
import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Cell, User, Point } from '../types';
import { getCellBounds } from '../utils';

interface GameMapProps {
  userLocation: Point | null;
  cells: Record<string, Cell>;
  users: Record<string, User>;
  activeUserId: string;
  currentPath: Point[]; 
  activeTrail?: Point[]; 
  focusPoint?: Point | null;
  showLoopPreview?: boolean;
  onMapClick?: (lat: number, lng: number) => void;
  targetLocation?: Point | null;
  plannedRoute?: Point[];
  originalStartPoint?: Point;
}

const GameMap: React.FC<GameMapProps> = ({ 
  userLocation, cells, users, activeUserId, currentPath, activeTrail = [],
  focusPoint, showLoopPreview, onMapClick, targetLocation, plannedRoute,
  originalStartPoint
}) => {
  const mapRef = useRef<L.Map | null>(null);
  const pathLayerRef = useRef<L.Polyline | null>(null);
  const activeTrailLayerRef = useRef<L.Polyline | null>(null);
  const plannedRouteLayerRef = useRef<L.Polyline | null>(null);
  const previewPolygonRef = useRef<L.Polygon | null>(null);
  const canvasLayerRef = useRef<L.Canvas | null>(null);
  const territoryGroupRef = useRef<L.LayerGroup | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const startMarkerRef = useRef<L.Marker | null>(null);
  const targetMarkerRef = useRef<L.CircleMarker | null>(null);
  const mapId = 'domina-tactical-map';

  const onMapClickRef = useRef(onMapClick);
  useEffect(() => {
    onMapClickRef.current = onMapClick;
  }, [onMapClick]);

  const userColor = users[activeUserId]?.color || '#3B82F6';

  useEffect(() => {
    if (!mapRef.current) {
      const initialLat = userLocation?.lat || -23.5505;
      const initialLng = userLocation?.lng || -46.6333;

      mapRef.current = L.map(mapId, {
        zoomControl: false,
        attributionControl: false,
        fadeAnimation: true,
        inertia: true,
        tap: false,
        preferCanvas: true
      }).setView([initialLat, initialLng], 18);

      // Usando CartoDB Dark Matter com labels para facilitar a orientação
      L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        maxZoom: 22,
        subdomains: 'abcd',
        className: 'map-tiles'
      }).addTo(mapRef.current);

      canvasLayerRef.current = L.canvas({ padding: 0.1 }).addTo(mapRef.current);
      territoryGroupRef.current = L.layerGroup().addTo(mapRef.current);
      
      previewPolygonRef.current = L.polygon([], {
        fillColor: userColor,
        fillOpacity: 0.2,
        weight: 1.5,
        color: 'white',
        dashArray: '4, 4',
        renderer: canvasLayerRef.current,
        interactive: false
      }).addTo(mapRef.current);

      pathLayerRef.current = L.polyline([], {
        color: 'rgba(255, 255, 255, 0.2)',
        weight: 3,
        opacity: 0.5,
        lineCap: 'round',
        lineJoin: 'round',
        renderer: canvasLayerRef.current,
        interactive: false
      }).addTo(mapRef.current);

      activeTrailLayerRef.current = L.polyline([], {
        color: 'white',
        weight: 5,
        opacity: 1.0,
        lineCap: 'round',
        lineJoin: 'round',
        renderer: canvasLayerRef.current,
        interactive: false,
        className: 'domina-active-path'
      }).addTo(mapRef.current);

      plannedRouteLayerRef.current = L.polyline([], {
        color: '#3B82F6',
        weight: 3,
        opacity: 0.6,
        dashArray: '8, 12',
        interactive: false
      }).addTo(mapRef.current);

      mapRef.current.on('click', (e) => {
        if (onMapClickRef.current) {
          onMapClickRef.current(e.latlng.lat, e.latlng.lng);
        }
      });

      // Forçar atualização do tamanho
      setTimeout(() => {
        if (mapRef.current) {
          mapRef.current.invalidateSize();
        }
      }, 100);
    }
  }, []);

  useEffect(() => {
    if (userLocation && mapRef.current) {
      mapRef.current.invalidateSize();
    }
  }, [!!userLocation]);

  useEffect(() => {
    if (previewPolygonRef.current) {
      if (showLoopPreview && originalStartPoint && userLocation) {
        const latLngs = [...activeTrail.map(p => [p.lat, p.lng] as L.LatLngTuple), [originalStartPoint.lat, originalStartPoint.lng]];
        previewPolygonRef.current.setLatLngs(latLngs);
        const el = previewPolygonRef.current.getElement();
        if (el) el.style.animation = 'path-pulse 1s infinite alternate';
      } else {
        previewPolygonRef.current.setLatLngs([]);
      }
    }
  }, [showLoopPreview, activeTrail, originalStartPoint, userLocation]);

  useEffect(() => {
    if (!mapRef.current || !territoryGroupRef.current) return;
    territoryGroupRef.current.clearLayers();

    Object.values(cells).forEach((cell: Cell) => {
      const owner = users[cell.ownerId || ''];
      if (!owner) return;
      
      const b = getCellBounds(cell.id);
      const leafletBounds: L.LatLngExpression[] = [
        [b[0], b[1]],
        [b[2], b[1]],
        [b[2], b[3]],
        [b[0], b[3]]
      ];
      
      L.polygon(leafletBounds, {
        renderer: canvasLayerRef.current,
        stroke: false,
        fillColor: owner.color,
        fillOpacity: 0.45,
        interactive: false
      }).addTo(territoryGroupRef.current!);
    });
  }, [cells, users]);

  useEffect(() => {
    if (pathLayerRef.current && currentPath.length > 0) {
      const latLngs = currentPath.map(p => [p.lat, p.lng] as L.LatLngTuple);
      pathLayerRef.current.setLatLngs(latLngs);
    } else if (pathLayerRef.current) {
      pathLayerRef.current.setLatLngs([]);
    }
  }, [currentPath]);

  useEffect(() => {
    if (activeTrailLayerRef.current && activeTrail.length > 0) {
      const latLngs = activeTrail.map(p => [p.lat, p.lng] as L.LatLngTuple);
      activeTrailLayerRef.current.setLatLngs(latLngs);
    } else if (activeTrailLayerRef.current) {
      activeTrailLayerRef.current.setLatLngs([]);
    }
  }, [activeTrail]);

  useEffect(() => {
    if (plannedRouteLayerRef.current) {
      if (plannedRoute && plannedRoute.length > 0) {
        const latLngs = plannedRoute.map(p => [p.lat, p.lng] as L.LatLngTuple);
        plannedRouteLayerRef.current.setLatLngs(latLngs);
      } else {
        plannedRouteLayerRef.current.setLatLngs([]);
      }
    }
  }, [plannedRoute]);

  useEffect(() => {
    if (!mapRef.current) return;
    if (originalStartPoint) {
      const pos = [originalStartPoint.lat, originalStartPoint.lng] as L.LatLngExpression;
      if (!startMarkerRef.current) {
        startMarkerRef.current = L.marker(pos, {
          icon: L.divIcon({
            className: 'start-marker',
            html: `
              <div class="relative w-8 h-8 flex items-center justify-center">
                <div class="absolute inset-0 bg-white rounded-full animate-ping opacity-20"></div>
                <div class="w-4 h-4 rounded-full bg-white border-4 border-blue-500 shadow-[0_0_15px_rgba(255,255,255,1)]"></div>
              </div>
            `,
            iconSize: [32, 32],
            iconAnchor: [16, 16]
          }),
          zIndexOffset: 900
        }).addTo(mapRef.current);
      } else {
        startMarkerRef.current.setLatLng(pos);
      }
    } else if (startMarkerRef.current) {
      startMarkerRef.current.remove();
      startMarkerRef.current = null;
    }
  }, [originalStartPoint]);

  useEffect(() => {
    if (!mapRef.current) return;
    if (targetLocation) {
      const pos = [targetLocation.lat, targetLocation.lng] as L.LatLngExpression;
      if (!targetMarkerRef.current) {
        targetMarkerRef.current = L.circleMarker(pos, {
          radius: 12,
          color: '#3B82F6',
          weight: 2,
          fillColor: '#3B82F6',
          fillOpacity: 0.2,
        }).addTo(mapRef.current);
        
        const iconElement = targetMarkerRef.current.getElement();
        if (iconElement) iconElement.style.animation = 'pulse-blue 1.5s infinite';
      } else {
        targetMarkerRef.current.setLatLng(pos);
      }
    } else if (targetMarkerRef.current) {
      targetMarkerRef.current.remove();
      targetMarkerRef.current = null;
    }
  }, [targetLocation]);

  useEffect(() => {
    if (userLocation && mapRef.current) {
      const pos = [userLocation.lat, userLocation.lng] as L.LatLngExpression;
      if (!markerRef.current) {
        markerRef.current = L.marker(pos, {
          icon: L.divIcon({
            className: 'player-marker',
            html: `<div class="w-5 h-5 rounded-full bg-white border-4 border-blue-600 shadow-[0_0_20px_rgba(37,99,235,0.8)]"></div>`,
            iconSize: [20, 20],
            iconAnchor: [10, 10]
          }),
          zIndexOffset: 1000
        }).addTo(mapRef.current);
      } else {
        markerRef.current.setLatLng(pos);
      }
      mapRef.current.panTo(pos, { animate: true, duration: 0.3 });
    }
  }, [userLocation]);

  return (
    <>
      <style>{`
        @keyframes pulse-blue {
          0% { transform: scale(1); opacity: 0.8; }
          50% { transform: scale(1.4); opacity: 0.3; }
          100% { transform: scale(1); opacity: 0.8; }
        }
        @keyframes path-pulse {
          from { opacity: 0.2; }
          to { opacity: 0.6; }
        }
        .domina-active-path {
          filter: drop-shadow(0 0 10px rgba(255,255,255,1));
        }
        /* Ajuste de visibilidade agressivo para o mapa tático */
        .map-tiles {
          filter: brightness(1.6) contrast(1.1) saturate(1.2);
        }
        .leaflet-tile {
          /* Garante que o mapa não tenha filtros que ocultem ruas */
        }
      `}</style>
      <div id={mapId} className="h-full w-full bg-black outline-none" style={{ minHeight: '100%' }} />
    </>
  );
};

export default GameMap;
