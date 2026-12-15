export interface Coordinates {
  lat: number;
  lon: number;
}

export interface GeocodeMeta {
  strategy?: string;
  precision?: 'manual' | 'provided' | 'exact' | 'street' | 'cep' | 'neighborhood' | 'none' | string;
  approximate?: boolean;
  source?: string;
  displayName?: string;
  queryUsed?: string;
}

export interface DeliveryItem {
  id: string | number;
  label?: string;
  address: string;
  displayAddress?: string;
  streetAddress?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  hasStreetNumber?: boolean;
  isSpecialZip?: boolean;
  isGenericZip?: boolean;
  trackingCode?: string | null;
  taskId?: string | null;
  originalSequence?: number;
  externalStop?: string | null;
  cacheStatus?: string;
  coords?: Coordinates | null;
  status?: 'pending' | 'success' | 'error';
  priorityWeight?: number;
  platform?: 'shopee' | 'mercado_livre' | null;
  observation?: string | null;
  phone?: string | null;
  cargoZone?: string;
  timeWindowStartMin?: number | null;
  timeWindowEndMin?: number | null;
  geocodeMeta?: GeocodeMeta;
  originalData?: Record<string, unknown>;
}

export interface RouteGeometry {
  type: 'LineString';
  coordinates: [number, number][];
}

export interface RouteInfo {
  orderedItems: DeliveryItem[];
  geometry: RouteGeometry | null;
  distance: number;
  duration: number;
  optimizeBy?: 'distance' | 'duration';
  routeProfile?: 'neutral' | 'shopee' | 'mercado_livre';
  advancedConstraints?: boolean;
  baseline?: {
    distance: number;
    duration: number;
  };
  meta?: {
    solver?: string;
    exact?: boolean;
    costBasis?: string;
    profile?: string;
    liveReoptimized?: boolean;
    reoptimizedFromGps?: boolean;
  };
}

export type StopStatusValue = 'pending' | 'done' | 'failed';

export interface DeliveryProof {
  resolvedAt?: string;
  recipient?: string;
  note?: string;
}

export interface GeocodeMetrics {
  mode: 'fast' | 'accurate';
  total: number;
  processed: number;
  successCount: number;
  approximateCount: number;
  errorCount: number;
  cacheHits: number;
  cacheMisses: number;
  uniqueAddresses: number;
  secondPassLookups: number;
  networkRequests: number;
  durationMs: number;
}
