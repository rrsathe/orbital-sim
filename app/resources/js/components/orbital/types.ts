export type OrbitRegime = 'LEO' | 'MEO' | 'GEO' | 'HEO';

export interface CatalogMeta {
    object_count: number;
    synced_at_unix_ms: number;
    etag: string;
    source: string;
    group: string;
    regime_counts: {
        leo: number;
        meo: number;
        geo: number;
        heo: number;
    };
    cache_age_sec: number;
}

export interface SatelliteTelemetry {
    index: number;
    noradId: number;
    name: string;
    objectId: string;
    latDeg: number;
    lonDeg: number;
    altKm: number;
    speedKms: number;
    inclinationDeg: number;
    periodMin: number;
    eccentricity: number;
    regime: OrbitRegime;
}

export interface SearchHit {
    index: number;
    noradId: number;
    name: string;
    objectId: string;
    regime: OrbitRegime;
}

export interface WorkerFrameMessage {
    type: 'frame';
    positions: Float32Array;
    flags: Uint8Array;
    validCount: number;
    totalCount: number;
    simTimeMs: number;
    sunDir: [number, number, number];
    propMs: number;
}

export interface WorkerLoadedMessage {
    type: 'loaded';
}

export interface WorkerReadyMessage {
    type: 'ready';
    count: number;
    generatedUnixMs: number;
}

export interface WorkerSearchResultMessage {
    type: 'searchResult';
    hits: SearchHit[];
}

export interface WorkerSelectResultMessage {
    type: 'selectResult';
    telemetry: SatelliteTelemetry | null;
    orbitPath: Float32Array;
}

export interface WorkerPickResultMessage {
    type: 'pickResult';
    index: number;
}

export interface WorkerErrorMessage {
    type: 'error';
    message: string;
}

export type WorkerOutgoingMessage =
    | WorkerLoadedMessage
    | WorkerReadyMessage
    | WorkerFrameMessage
    | WorkerSearchResultMessage
    | WorkerSelectResultMessage
    | WorkerPickResultMessage
    | WorkerErrorMessage;
