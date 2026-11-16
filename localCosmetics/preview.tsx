/*
 * LocalCosmetics - a Vencord userplugin
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Paragraph } from "@components/Paragraph";
import { IconUtils, useEffect, UserProfileStore, UserStore, useRef, useState } from "@webpack/common";

import { Badge, BannerCrop, CUSTOM_SKU_ID, Decoration, Nameplate, state } from "./state";

const NAMEPLATE_CDN = "https://cdn.discordapp.com/assets/collectibles/";
const BADGE_CDN = "https://cdn.discordapp.com/badge-icons/";

/** Width / height of the banner area on a profile */
const BANNER_ASPECT = 17 / 6;
const BANNER_OUT_W = 1360;
const BANNER_OUT_H = 480;

export const DEFAULT_CROP: BannerCrop = { x: 0.5, y: 0.5, zoom: 1 };

export const toHex = (color: number) => "#" + color.toString(16).padStart(6, "0");
export const fromHex = (hex: string) => parseInt(hex.slice(1), 16);

export function decorationUrl(item: Decoration, animate = false, size = 96) {
    if (item.skuId === CUSTOM_SKU_ID) return item.asset;
    try {
        return IconUtils.getAvatarDecorationURL({ avatarDecoration: item as any, size, canAnimate: animate });
    } catch {
        return undefined;
    }
}

export const nameplateUrl = (item: Nameplate) => `${NAMEPLATE_CDN}${item.asset.endsWith("/") ? item.asset : item.asset + "/"}static.png`;
export const badgeUrl = (badge: Badge) => badge.icon.startsWith("http") ? badge.icon : `${BADGE_CDN}${badge.icon}.png`;

/** How much bigger than the banner box the image is drawn, per axis (1 = exactly fills it) */
function coverSize(imageAspect: number, zoom: number) {
    return imageAspect >= BANNER_ASPECT
        ? { w: zoom * imageAspect / BANNER_ASPECT, h: zoom }
        : { w: zoom, h: zoom * BANNER_ASPECT / imageAspect };
}

function loadImage(src: string) {
    return new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Image failed to load"));
        img.src = src;
    });
}

/** Bakes the chosen part of the image into a banner-shaped picture */
export async function renderBanner(source: string, crop: BannerCrop) {
    const img = await loadImage(source);
    const size = coverSize(img.naturalWidth / img.naturalHeight, crop.zoom);
    const w = size.w * BANNER_OUT_W;
    const h = size.h * BANNER_OUT_H;

    const canvas = document.createElement("canvas");
    canvas.width = BANNER_OUT_W;
    canvas.height = BANNER_OUT_H;
    canvas.getContext("2d")!.drawImage(img, -(w - BANNER_OUT_W) * crop.x, -(h - BANNER_OUT_H) * crop.y, w, h);
    return canvas.toDataURL("image/webp", 0.92);
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Drag to choose which part of the image shows, slide to zoom.
 * Calls onCommit shortly after the last change, not on every pixel.
 */
export function BannerCropper({ source, initial, onCommit }: { source: string; initial: BannerCrop; onCommit(crop: BannerCrop): void; }) {
    const [crop, setCrop] = useState(initial);
    const [aspect, setAspect] = useState<number | null>(null);
    const drag = useRef<{ x: number; y: number; crop: BannerCrop; } | null>(null);
    const dirty = useRef(false);

    useEffect(() => {
        let alive = true;
        loadImage(source).then(img => alive && setAspect(img.naturalWidth / img.naturalHeight), () => { });
        return () => { alive = false; };
    }, [source]);

    useEffect(() => {
        if (!dirty.current) return;
        const timer = setTimeout(() => {
            dirty.current = false;
            onCommit(crop);
        }, 250);
        return () => clearTimeout(timer);
    }, [crop]);

    const change = (next: BannerCrop) => {
        dirty.current = true;
        setCrop(next);
    };

    if (aspect == null) return null;
    const size = coverSize(aspect, crop.zoom);

    return (
        <div style={{ marginBottom: 8 }}>
            <div
                style={{
                    position: "relative",
                    width: "100%",
                    aspectRatio: `${BANNER_ASPECT}`,
                    overflow: "hidden",
                    borderRadius: 8,
                    cursor: drag.current ? "grabbing" : "grab",
                    touchAction: "none",
                    userSelect: "none"
                }}
                onPointerDown={e => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drag.current = { x: e.clientX, y: e.clientY, crop };
                }}
                onPointerMove={e => {
                    const start = drag.current;
                    if (!start) return;
                    const box = e.currentTarget.getBoundingClientRect();
                    const dx = (e.clientX - start.x) / box.width;
                    const dy = (e.clientY - start.y) / box.height;
                    change({
                        zoom: start.crop.zoom,
                        x: size.w > 1 ? clamp01(start.crop.x - dx / (size.w - 1)) : 0.5,
                        y: size.h > 1 ? clamp01(start.crop.y - dy / (size.h - 1)) : 0.5
                    });
                }}
                onPointerUp={() => { drag.current = null; }}
                onPointerCancel={() => { drag.current = null; }}
            >
                <img
                    src={source}
                    alt=""
                    draggable={false}
                    style={{
                        position: "absolute",
                        maxWidth: "none",
                        width: `${size.w * 100}%`,
                        height: `${size.h * 100}%`,
                        left: `${-(size.w - 1) * crop.x * 100}%`,
                        top: `${-(size.h - 1) * crop.y * 100}%`
                    }}
                />
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, color: "var(--text-default)", fontSize: 14 }}>
                Zoom
                <input
                    type="range"
                    min={1}
                    max={4}
                    step={0.01}
                    value={crop.zoom}
                    style={{ flex: 1 }}
                    onChange={e => change({ ...crop, zoom: Number(e.currentTarget.value) })}
                />
            </label>
            <Paragraph>Drag the picture to choose which part shows.</Paragraph>
        </div>
    );
}

/** A color picker that reports once you pause, not on every pixel of a drag */
export function ColorInput({ value, label, onCommit }: { value: number; label: string; onCommit(color: number): void; }) {
    const [local, setLocal] = useState(value);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

    useEffect(() => setLocal(value), [value]);
    useEffect(() => () => clearTimeout(timer.current), []);

    return (
        <input
            type="color"
            aria-label={label}
            title={label}
            value={toHex(local)}
            onChange={e => {
                const next = fromHex(e.currentTarget.value);
                setLocal(next);
                clearTimeout(timer.current);
                timer.current = setTimeout(() => onCommit(next), 250);
            }}
        />
    );
}

/** A small stand-in for your profile card that updates as you change things */
export function LivePreview() {
    const me = UserStore.getCurrentUser();
    if (!me) return null;

    const profile = UserProfileStore.getUserProfile(me.id);
    const badges: Badge[] = profile?.badges ?? state.badges;
    const [primary, accent] = state.themeColors ?? [];
    const nameColors = state.nameStyle?.colors ?? [];
    const decoration = state.decoration && decorationUrl(state.decoration, true, 160);
    const effectImage = state.effect?.config.thumbnailPreviewSrc;

    const nameStyle: React.CSSProperties = nameColors.length > 1
        ? { backgroundImage: `linear-gradient(90deg, ${toHex(nameColors[0])}, ${toHex(nameColors[1])})`, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }
        : nameColors.length ? { color: toHex(nameColors[0]) } : {};

    return (
        <div
            style={{
                position: "sticky",
                top: 0,
                zIndex: 2,
                display: "flex",
                justifyContent: "center",
                padding: "8px 0 12px",
                marginBottom: 12,
                background: "var(--modal-background, var(--background-base-low))"
            }}
        >
            <div
                style={{
                    position: "relative",
                    width: 300,
                    borderRadius: 12,
                    overflow: "hidden",
                    color: "var(--text-default)",
                    background: primary != null
                        ? `linear-gradient(${toHex(primary)}, ${toHex(accent ?? primary)})`
                        : "var(--background-surface-high, var(--background-mod-subtle))",
                    boxShadow: "0 2px 10px rgba(0, 0, 0, 0.3)"
                }}
            >
                <div
                    style={{
                        height: 106,
                        background: state.banner
                            ? `center / cover no-repeat url(${JSON.stringify(state.banner)})`
                            : primary != null ? toHex(primary) : "var(--background-mod-strong)"
                    }}
                />

                <div style={{ position: "absolute", top: 62, left: 14, width: 80, height: 80 }}>
                    <img
                        src={me.getAvatarURL(undefined, 128, true)}
                        alt=""
                        style={{ width: 80, height: 80, borderRadius: "50%", objectFit: "cover", border: "4px solid rgba(0, 0, 0, 0.35)", boxSizing: "border-box" }}
                    />
                    {decoration && (
                        <img src={decoration} alt="" style={{ position: "absolute", top: -8, left: -8, width: 96, height: 96, pointerEvents: "none" }} />
                    )}
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", flexWrap: "wrap", gap: 2, minHeight: 26, padding: "8px 10px 0 104px" }}>
                    {badges.map(badge => (
                        <img key={badge.id} src={badgeUrl(badge)} alt={badge.description} title={badge.description} style={{ width: 20, height: 20 }} />
                    ))}
                </div>

                <div style={{ padding: "14px 16px 16px" }}>
                    <div style={{ fontSize: 20, fontWeight: 700, lineHeight: "24px", width: "fit-content", ...nameStyle }}>
                        {me.globalName ?? me.username}
                    </div>
                    <div style={{ fontSize: 14, opacity: 0.8 }}>{me.username}</div>

                    {state.nameplate && (
                        <div style={{ position: "relative", marginTop: 10, height: 34, borderRadius: 8, overflow: "hidden", background: "rgba(0, 0, 0, 0.25)" }}>
                            <img
                                src={nameplateUrl(state.nameplate)}
                                alt=""
                                style={{ position: "absolute", right: 0, height: "100%" }}
                                onError={e => (e.currentTarget.style.visibility = "hidden")}
                            />
                            <span style={{ position: "relative", lineHeight: "34px", paddingLeft: 10, fontSize: 14, fontWeight: 600 }}>
                                {me.globalName ?? me.username}
                            </span>
                        </div>
                    )}
                </div>

                {effectImage && (
                    <img src={effectImage} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none" }} />
                )}
            </div>
        </div>
    );
}
