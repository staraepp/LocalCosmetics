/*
 * LocalCosmetics - a Vencord userplugin
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";

/** Marks a decoration whose `asset` is an image URL instead of a Discord asset hash */
export const CUSTOM_SKU_ID = "108111999710899111115"; // not a real SKU

export interface Decoration {
    asset: string;
    skuId: string;
    name?: string;
}

export interface Nameplate {
    asset: string;
    skuId: string;
    label?: string;
    palette?: string;
    type?: number;
    name?: string;
}

export interface Effect {
    /** The object Discord keeps on a profile as `profileEffect` */
    config: Record<string, any>;
    /** Older builds also keep a separate effect id next to it */
    id?: string;
    name?: string;
}

export interface NameStyle {
    fontId: number;
    effectId: number;
    colors: number[];
}

export interface Badge {
    id: string;
    description: string;
    icon: string;
    link?: string;
}

export interface BannerCrop {
    /** 0 = left edge showing, 1 = right edge showing */
    x: number;
    /** 0 = top edge showing, 1 = bottom edge showing */
    y: number;
    /** 1 = as much of the image as fits */
    zoom: number;
}

export interface Look {
    /** What Discord is given to draw: an https URL or a data: URL */
    banner: string | null;
    /** The untouched image a cropped banner was made from, so it can be re-cropped */
    bannerSource: string | null;
    bannerCrop: BannerCrop | null;
    /** A data: URL shown instead of your avatar */
    avatar: string | null;
    decoration: Decoration | null;
    nameplate: Nameplate | null;
    effect: Effect | null;
    themeColors: [number, number] | null;
    nameStyle: NameStyle | null;
    /** Shown in addition to the badges you really have */
    badges: Badge[];
}

export interface LocalState extends Look {
    outfits: Record<string, Look>;
}

export interface Catalog {
    decorations: Record<string, Decoration>;
    nameplates: Record<string, Nameplate>;
    effects: Record<string, Effect>;
    badges: Record<string, Badge>;
}

const STATE_KEY = "LocalCosmetics_state";
const CATALOG_KEY = "LocalCosmetics_catalog";

const emptyLook = (): Look => ({
    banner: null,
    bannerSource: null,
    bannerCrop: null,
    avatar: null,
    decoration: null,
    nameplate: null,
    effect: null,
    themeColors: null,
    nameStyle: null,
    badges: []
});

export const state: LocalState = { ...emptyLook(), outfits: {} };
export const catalog: Catalog = { decorations: {}, nameplates: {}, effects: {}, badges: {} };

/** Goes up on every change, so cached copies know when they are out of date */
export let stateVersion = 0;

const listeners = new Set<() => void>();

export function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

function notify() {
    stateVersion++;
    for (const listener of listeners) listener();
}

export async function loadState() {
    const [savedState, savedCatalog] = await DataStore.getMany([STATE_KEY, CATALOG_KEY]);
    if (savedState) Object.assign(state, savedState);
    if (savedCatalog) Object.assign(catalog, savedCatalog);
    state.badges ??= [];
    state.outfits ??= {};
    notify();
}

export function setState(patch: Partial<LocalState>) {
    Object.assign(state, patch);
    notify();
    return DataStore.set(STATE_KEY, state);
}

export function currentLook(): Look {
    const { outfits, ...look } = state;
    return structuredClone(look);
}

export function saveOutfit(name: string) {
    return setState({ outfits: { ...state.outfits, [name]: currentLook() } });
}

export function deleteOutfit(name: string) {
    const { [name]: _, ...rest } = state.outfits;
    return setState({ outfits: rest });
}

export function wearOutfit(name: string) {
    const outfit = state.outfits[name];
    if (!outfit) return Promise.resolve();
    return setState({ ...emptyLook(), ...structuredClone(outfit) });
}

export function clearLook() {
    return setState(emptyLook());
}

let catalogSaveTimer: ReturnType<typeof setTimeout> | undefined;

function catalogChanged() {
    notify();
    clearTimeout(catalogSaveTimer);
    catalogSaveTimer = setTimeout(() => DataStore.set(CATALOG_KEY, catalog), 1000);
}

export function clearCatalog() {
    catalog.decorations = {};
    catalog.nameplates = {};
    catalog.effects = {};
    catalog.badges = {};
    catalogChanged();
}

const camel = (key: string) => key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** Turns snake_case API objects into the camelCase shape the client stores on records */
function camelize(value: any): any {
    if (Array.isArray(value)) return value.map(camelize);
    if (value == null || typeof value !== "object") return value;

    const out: Record<string, any> = {};
    for (const key of Object.keys(value)) out[camel(key)] = camelize(value[key]);
    return out;
}

const isBadge = (b: any): b is Badge =>
    b != null && typeof b.id === "string" && typeof b.icon === "string" && typeof b.description === "string";

/**
 * Walks whatever Discord dispatched after loading the Shop or a profile and
 * keeps every avatar decoration, nameplate, profile effect and badge it can
 * recognise. It only goes by field names, so it does not depend on the exact
 * payload layout.
 */
export function collectFromPayload(payload: unknown) {
    const seen = new Set<object>();
    let found = 0;

    const visit = (node: any, inheritedName: string | undefined, depth: number) => {
        if (node == null || typeof node !== "object" || depth > 14 || seen.has(node)) return;
        seen.add(node);

        if (node instanceof Map) {
            for (const value of node.values()) visit(value, inheritedName, depth + 1);
            return;
        }
        if (Array.isArray(node)) {
            for (const value of node) visit(value, inheritedName, depth + 1);
            return;
        }

        if (Array.isArray(node.badges)) {
            for (const badge of node.badges) {
                if (!isBadge(badge) || catalog.badges[badge.id]) continue;
                catalog.badges[badge.id] = { id: badge.id, description: badge.description, icon: badge.icon, link: badge.link };
                found++;
            }
        }

        const name = typeof node.name === "string" && node.name ? node.name : inheritedName;
        const skuId = node.skuId ?? node.sku_id;

        if (typeof skuId === "string") {
            if (typeof node.asset === "string" && node.asset) {
                const isNameplate = node.type === 2 || node.asset.startsWith("nameplates/") || typeof node.palette === "string";
                if (isNameplate) {
                    catalog.nameplates[skuId] = {
                        asset: node.asset,
                        skuId,
                        label: node.label,
                        palette: node.palette,
                        type: node.type,
                        name: name ?? node.label
                    };
                    found++;
                } else if (node.type === 0 || node.type == null) {
                    catalog.decorations[skuId] = { asset: node.asset, skuId, name: name ?? node.label };
                    found++;
                }
            } else if (Array.isArray(node.effects)) {
                const config = camelize(node);
                catalog.effects[skuId] = {
                    config,
                    id: typeof node.id === "string" ? node.id : undefined,
                    name: name ?? config.title
                };
                found++;
            }
        }

        for (const key of Object.keys(node)) visit(node[key], name, depth + 1);
    };

    try {
        visit(payload, undefined, 0);
    } catch { }

    if (found) catalogChanged();
    return found;
}
