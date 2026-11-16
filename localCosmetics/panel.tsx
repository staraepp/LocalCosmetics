/*
 * LocalCosmetics - a Vencord userplugin
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { Flex } from "@components/Flex";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { chooseFile } from "@utils/web";
import { findByPropsLazy } from "@webpack";
import { showToast, TextInput, useEffect, useReducer, useState } from "@webpack/common";

import { refresh } from ".";
import { badgeUrl, BannerCropper, ColorInput, decorationUrl, DEFAULT_CROP, LivePreview, nameplateUrl, renderBanner, toHex } from "./preview";
import {
    Badge, BannerCrop, catalog, clearCatalog, clearLook, CUSTOM_SKU_ID, Decoration, deleteOutfit, Effect,
    LocalState, Nameplate, saveOutfit, setState, state, subscribe, wearOutfit
} from "./state";

const MAX_SHOWN = 90;

// Discord's own lists of name fonts and effects, so new ones show up by themselves
const NameFonts = findByPropsLazy("DEFAULT", "CHERRY_BOMB", "CHICLE", "MUSEO_MODERNO");
const NameEffects = findByPropsLazy("SOLID", "GRADIENT", "NEON", "TOON", "POP", "GLOW");

function enumOptions(lazyEnum: any): Array<[string, number]> {
    try {
        return Object.entries(lazyEnum)
            .filter((entry): entry is [string, number] => typeof entry[1] === "number")
            .sort((a, b) => a[1] - b[1]);
    } catch {
        return [];
    }
}

const pretty = (key: string) => key.toLowerCase().replace(/_/g, " ").replace(/^./, c => c.toUpperCase());

function useLocalState() {
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    useEffect(() => subscribe(rerender), []);
}

/** Saves a change. Leave `text` out for changes made by dragging, so they do not pop a toast each time. */
async function apply(patch: Partial<LocalState>, text?: string) {
    await setState(patch);
    refresh();
    if (text) showToast({ text, variant: "success" });
}

function readAsDataUrl(file: File) {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

async function pickImage() {
    const file = await chooseFile("image/*");
    if (!file) return null;
    try {
        return { name: file.name, type: file.type, url: await readAsDataUrl(file) };
    } catch {
        showToast({ text: "Could not read that image", variant: "critical" });
        return null;
    }
}

const selectStyle: React.CSSProperties = {
    flex: 1,
    padding: "8px 10px",
    borderRadius: 8,
    color: "var(--text-default)",
    background: "var(--input-background-default, var(--background-mod-subtle))",
    border: "1px solid var(--border-subtle)"
};

function Tile({ label, image, wide, small, selected, onClick }: { label: string; image?: string; wide?: boolean; small?: boolean; selected: boolean; onClick(): void; }) {
    return (
        <button
            title={label}
            onClick={onClick}
            style={{
                width: wide ? 168 : small ? 56 : 80,
                padding: 6,
                borderRadius: 8,
                cursor: "pointer",
                color: "var(--text-default)",
                background: "var(--background-mod-subtle)",
                border: `2px solid ${selected ? "var(--brand-500)" : "transparent"}`,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 4
            }}
        >
            {image && (
                <img
                    src={image}
                    alt=""
                    loading="lazy"
                    style={{ width: "100%", height: wide ? 36 : small ? 28 : 64, objectFit: "contain" }}
                    onError={e => (e.currentTarget.style.visibility = "hidden")}
                />
            )}
            {!small && (
                <span style={{ fontSize: 11, lineHeight: "13px", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {label}
                </span>
            )}
        </button>
    );
}

function Section({ title, current, onClear, children }: { title: string; current: string | null; onClear(): void; children: React.ReactNode; }) {
    return (
        <section style={{ marginBottom: 24 }}>
            <Flex alignItems="center" justifyContent="space-between" style={{ marginBottom: 8 }}>
                <Heading tag="h4">{title}</Heading>
                <Flex alignItems="center" gap="8px">
                    <Paragraph style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{current ?? "None"}</Paragraph>
                    <Button size="small" variant="secondary" disabled={!current} onClick={onClear}>Remove</Button>
                </Flex>
            </Flex>
            {children}
        </section>
    );
}

function Picker<T extends { name?: string; description?: string; }>({ items, query, empty, render }: { items: Record<string, T>; query: string; empty: string; render(item: T, id: string): React.ReactNode; }) {
    const label = (item: T) => item.name ?? item.description ?? "";
    const entries = Object.entries(items)
        .filter(([, item]) => !query || label(item).toLowerCase().includes(query))
        .sort(([, a], [, b]) => label(a).localeCompare(label(b)));

    if (!entries.length) return <Paragraph>{query ? "Nothing matches that search." : empty}</Paragraph>;

    return (
        <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, maxHeight: 260, overflowY: "auto" }}>
                {entries.slice(0, MAX_SHOWN).map(([id, item]) => render(item, id))}
            </div>
            {entries.length > MAX_SHOWN && <Paragraph>Showing {MAX_SHOWN} of {entries.length}. Search to narrow it down.</Paragraph>}
        </>
    );
}

const SHOP_EMPTY = "Nothing here yet. Open the Shop once and browse it, then come back.";

function Outfits() {
    const [name, setName] = useState("");
    const names = Object.keys(state.outfits).sort((a, b) => a.localeCompare(b));
    const trimmed = name.trim();

    return (
        <section style={{ marginBottom: 24 }}>
            <Heading tag="h4" style={{ marginBottom: 8 }}>Outfits</Heading>
            <Flex alignItems="center" gap="8px">
                <div style={{ flex: 1 }}>
                    <TextInput placeholder="Name this look" value={name} onChange={setName} />
                </div>
                <Button
                    size="small"
                    disabled={!trimmed}
                    onClick={async () => {
                        await saveOutfit(trimmed);
                        setName("");
                        showToast({ text: `Saved "${trimmed}"`, variant: "success" });
                    }}
                >
                    {state.outfits[trimmed] ? "Overwrite" : "Save current look"}
                </Button>
                <Button
                    size="small"
                    variant="dangerSecondary"
                    onClick={async () => {
                        await clearLook();
                        refresh();
                        showToast({ text: "Everything taken off", variant: "success" });
                    }}
                >
                    Take everything off
                </Button>
            </Flex>
            {names.map(outfit => (
                <Flex key={outfit} alignItems="center" justifyContent="space-between" style={{ marginTop: 8 }}>
                    <Paragraph>{outfit}</Paragraph>
                    <Flex gap="8px">
                        <Button
                            size="small"
                            variant="secondary"
                            onClick={async () => {
                                await wearOutfit(outfit);
                                refresh();
                                showToast({ text: `Wearing "${outfit}"`, variant: "success" });
                            }}
                        >
                            Wear
                        </Button>
                        <Button size="small" variant="dangerSecondary" onClick={() => deleteOutfit(outfit)}>Delete</Button>
                    </Flex>
                </Flex>
            ))}
        </section>
    );
}

function NameStyleSection() {
    const fonts = enumOptions(NameFonts);
    const effects = enumOptions(NameEffects);
    const style = state.nameStyle;
    const fontId = style?.fontId ?? fonts[0]?.[1] ?? 0;
    const effectId = style?.effectId ?? effects[0]?.[1] ?? 0;
    const colors = style?.colors.length ? style.colors : [0x5865f2, 0xeb459e];

    const update = (patch: Partial<NonNullable<LocalState["nameStyle"]>>) =>
        apply({ nameStyle: { fontId, effectId, colors, ...patch } });

    const numberOrSelect = (options: Array<[string, number]>, value: number, onChange: (v: number) => void, label: string) =>
        options.length ? (
            <select aria-label={label} style={selectStyle} value={value} onChange={e => onChange(Number(e.currentTarget.value))}>
                {options.map(([key, id]) => <option key={key} value={id}>{pretty(key)}</option>)}
            </select>
        ) : (
            <input aria-label={label} type="number" min={0} style={selectStyle} value={value} onChange={e => onChange(Number(e.currentTarget.value) || 0)} />
        );

    return (
        <Section
            title="Name style"
            current={style ? "On" : null}
            onClear={() => apply({ nameStyle: null }, "Name style removed")}
        >
            <Flex alignItems="center" gap="8px">
                {numberOrSelect(fonts, fontId, v => update({ fontId: v }), "Font")}
                {numberOrSelect(effects, effectId, v => update({ effectId: v }), "Effect")}
                {[0, 1].map(i => (
                    <ColorInput
                        key={i}
                        label={i ? "Second color" : "First color"}
                        value={colors[i] ?? colors[0]}
                        onCommit={color => {
                            const next = [colors[0], colors[1] ?? colors[0]];
                            next[i] = color;
                            update({ colors: next });
                        }}
                    />
                ))}
            </Flex>
        </Section>
    );
}

export function SettingsPanel() {
    useLocalState();

    const [search, setSearch] = useState("");
    const [bannerUrl, setBannerUrl] = useState(state.banner?.startsWith("http") ? state.banner : "");
    const [asset, setAsset] = useState("");
    const [skuId, setSkuId] = useState("");
    const query = search.trim().toLowerCase();

    const bannerLabel = !state.banner ? null : state.banner.startsWith("data:") ? "Image from your computer" : state.banner;
    const themeColors = state.themeColors ?? [0x5865f2, 0x1e1f22];

    const cropBanner = async (crop: BannerCrop) => {
        const source = state.bannerSource;
        if (!source) return;
        try {
            await apply({ banner: await renderBanner(source, crop), bannerCrop: crop });
        } catch { }
    };

    return (
        <div>
            <Paragraph style={{ marginBottom: 16 }}>
                Everything here is drawn by your own client. Discord never receives it, so other people still see your real profile.
                You can also right-click anyone and use "Wear Locally" to copy what they have on.
            </Paragraph>

            <LivePreview />

            <Outfits />

            <Section
                title="Banner"
                current={bannerLabel}
                onClear={() => apply({ banner: null, bannerSource: null, bannerCrop: null }, "Banner removed")}
            >
                {state.bannerSource ? (
                    <BannerCropper
                        key={state.bannerSource.length + state.bannerSource.slice(-32)}
                        source={state.bannerSource}
                        initial={state.bannerCrop ?? DEFAULT_CROP}
                        onCommit={cropBanner}
                    />
                ) : state.banner && (
                    <>
                        <img src={state.banner} alt="" style={{ width: "100%", aspectRatio: "17 / 6", objectFit: "cover", borderRadius: 8, marginBottom: 8 }} />
                        <Paragraph style={{ marginBottom: 8 }}>GIFs and image URLs are shown as they are, centered. Choose a still image from your computer to crop it.</Paragraph>
                    </>
                )}
                <Flex alignItems="center" gap="8px">
                    <Button
                        size="small"
                        onClick={async () => {
                            const image = await pickImage();
                            if (!image) return;
                            if (image.type === "image/gif") {
                                await apply({ banner: image.url, bannerSource: null, bannerCrop: null }, "Banner set");
                                return;
                            }
                            try {
                                await apply({ banner: await renderBanner(image.url, DEFAULT_CROP), bannerSource: image.url, bannerCrop: DEFAULT_CROP }, "Banner set");
                            } catch {
                                showToast({ text: "Could not read that image", variant: "critical" });
                            }
                        }}
                    >
                        Choose image
                    </Button>
                    <div style={{ flex: 1 }}>
                        <TextInput placeholder="or paste an image URL" value={bannerUrl} onChange={setBannerUrl} />
                    </div>
                    <Button
                        size="small"
                        variant="secondary"
                        disabled={!/^https:\/\//.test(bannerUrl.trim())}
                        onClick={() => apply({ banner: bannerUrl.trim(), bannerSource: null, bannerCrop: null }, "Banner set")}
                    >
                        Use URL
                    </Button>
                </Flex>
            </Section>

            <Section
                title="Avatar"
                current={state.avatar ? "Image from your computer" : null}
                onClear={() => apply({ avatar: null }, "Avatar removed")}
            >
                <Flex alignItems="center" gap="12px">
                    {state.avatar && <img src={state.avatar} alt="" style={{ width: 48, height: 48, borderRadius: "50%", objectFit: "cover" }} />}
                    <Button
                        size="small"
                        onClick={async () => {
                            const image = await pickImage();
                            if (image) await apply({ avatar: image.url }, "Avatar set");
                        }}
                    >
                        Choose image or GIF
                    </Button>
                </Flex>
            </Section>

            <Section
                title="Profile colors"
                current={state.themeColors ? `${toHex(themeColors[0])} / ${toHex(themeColors[1])}` : null}
                onClear={() => apply({ themeColors: null }, "Profile colors removed")}
            >
                <Flex alignItems="center" gap="8px">
                    {[0, 1].map(i => (
                        <ColorInput
                            key={i}
                            label={i ? "Accent color" : "Primary color"}
                            value={themeColors[i]}
                            onCommit={color => {
                                const next: [number, number] = [themeColors[0], themeColors[1]];
                                next[i] = color;
                                apply({ themeColors: next });
                            }}
                        />
                    ))}
                    <Paragraph>Primary and accent</Paragraph>
                </Flex>
            </Section>

            <NameStyleSection />

            <div style={{ marginBottom: 16 }}>
                <TextInput placeholder="Search the items below" value={search} onChange={setSearch} />
            </div>

            <Section
                title="Avatar decoration"
                current={state.decoration ? state.decoration.name ?? state.decoration.asset : null}
                onClear={() => apply({ decoration: null }, "Avatar decoration removed")}
            >
                <Picker
                    items={catalog.decorations}
                    query={query}
                    empty={SHOP_EMPTY}
                    render={(item: Decoration, id) => (
                        <Tile
                            key={id}
                            label={item.name ?? item.asset}
                            image={decorationUrl(item)}
                            selected={state.decoration?.skuId === id}
                            onClick={() => apply({ decoration: item }, "Avatar decoration set")}
                        />
                    )}
                />
                <Flex alignItems="center" gap="8px" style={{ marginTop: 8 }}>
                    <Button
                        size="small"
                        onClick={async () => {
                            const image = await pickImage();
                            if (image) await apply({ decoration: { asset: image.url, skuId: CUSTOM_SKU_ID, name: image.name } }, "Avatar decoration set");
                        }}
                    >
                        Upload your own
                    </Button>
                    <div style={{ flex: 2 }}>
                        <TextInput placeholder="or an asset, e.g. a_1234abcd..." value={asset} onChange={setAsset} />
                    </div>
                    <div style={{ flex: 1 }}>
                        <TextInput placeholder="SKU ID" value={skuId} onChange={setSkuId} />
                    </div>
                    <Button
                        size="small"
                        variant="secondary"
                        disabled={!asset.trim() || !/^\d+$/.test(skuId.trim())}
                        onClick={() => apply({ decoration: { asset: asset.trim(), skuId: skuId.trim(), name: "Manual entry" } }, "Avatar decoration set")}
                    >
                        Use
                    </Button>
                </Flex>
            </Section>

            <Section
                title="Nameplate"
                current={state.nameplate ? state.nameplate.name ?? state.nameplate.label ?? state.nameplate.asset : null}
                onClear={() => apply({ nameplate: null }, "Nameplate removed")}
            >
                <Picker
                    items={catalog.nameplates}
                    query={query}
                    empty={SHOP_EMPTY}
                    render={(item: Nameplate, id) => (
                        <Tile
                            key={id}
                            wide
                            label={item.name ?? item.label ?? item.asset}
                            image={nameplateUrl(item)}
                            selected={state.nameplate?.skuId === id}
                            onClick={() => apply({ nameplate: item }, "Nameplate set")}
                        />
                    )}
                />
            </Section>

            <Section
                title="Profile effect"
                current={state.effect ? state.effect.name ?? state.effect.config.title ?? "Custom effect" : null}
                onClear={() => apply({ effect: null }, "Profile effect removed")}
            >
                <Picker
                    items={catalog.effects}
                    query={query}
                    empty={SHOP_EMPTY}
                    render={(item: Effect, id) => (
                        <Tile
                            key={id}
                            label={item.name ?? item.config.title ?? id}
                            image={item.config.thumbnailPreviewSrc}
                            selected={state.effect?.config.skuId === id}
                            onClick={() => apply({ effect: item }, "Profile effect set")}
                        />
                    )}
                />
            </Section>

            <Section
                title="Badges"
                current={state.badges.length ? `${state.badges.length} added` : null}
                onClear={() => apply({ badges: [] }, "Badges removed")}
            >
                <Picker
                    items={catalog.badges}
                    query={query}
                    empty="Nothing here yet. Badges are remembered from every profile you open."
                    render={(badge: Badge, id) => {
                        const on = state.badges.some(b => b.id === id);
                        return (
                            <Tile
                                key={id}
                                small
                                label={badge.description}
                                image={badgeUrl(badge)}
                                selected={on}
                                onClick={() => apply(
                                    { badges: on ? state.badges.filter(b => b.id !== id) : [...state.badges, badge] },
                                    on ? "Badge removed" : "Badge added"
                                )}
                            />
                        );
                    }}
                />
            </Section>

            <Flex alignItems="center" gap="8px">
                <Button size="small" variant="dangerSecondary" onClick={clearCatalog}>Forget remembered items</Button>
                <Paragraph>If something looks stale after a change, press Ctrl+R (Cmd+R on Mac).</Paragraph>
            </Flex>
        </div>
    );
}
