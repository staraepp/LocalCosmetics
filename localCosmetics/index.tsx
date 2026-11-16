/*
 * LocalCosmetics - a Vencord userplugin
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Shows a banner, avatar, avatar decoration, nameplate, profile effect,
 * profile colors, name style and badges on YOUR profile, on YOUR client only.
 * Nothing is sent to Discord and nobody else sees any of it.
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import type { User } from "@vencord/discord-types";
import { GuildMemberStore, IconUtils, Menu, showToast, UserProfileStore, UserStore } from "@webpack/common";

import { SettingsPanel } from "./panel";
import { Badge, collectFromPayload, CUSTOM_SKU_ID, loadState, LocalState, setState, state, stateVersion } from "./state";

const logger = new Logger("LocalCosmetics");

const undo: Array<() => void> = [];
let enabled = false;
let recordPatched = false;

/** Reads the signed-in user without going through our own wrappers */
let getMe = (): User | undefined => UserStore.getCurrentUser();

function isMe(userId: unknown) {
    return userId != null && userId === getMe()?.id;
}

/** Replaces obj[key] and remembers how to put the original back */
function wrapMethod(obj: any, key: string, make: (original: (...args: any[]) => any) => (...args: any[]) => any) {
    const original = obj?.[key];
    if (typeof original !== "function") {
        logger.warn(`${key} was not found, the part that depends on it will not show`);
        return;
    }

    const hadOwn = Object.prototype.hasOwnProperty.call(obj, key);
    try {
        obj[key] = make(original);
    } catch (e) {
        logger.warn(`Could not wrap ${key}`, e);
        return;
    }
    undo.push(() => {
        if (hadOwn) obj[key] = original;
        else delete obj[key];
    });
}

/**
 * Discord reads `user.avatarDecoration` and `user.nameplate` through getters
 * on the user record class, and builds avatar URLs through a method on it.
 * Wrapping those covers chat, member list, DMs, the account panel and profiles.
 */
function patchUserRecord() {
    if (recordPatched) return;

    const me = getMe();
    if (!me) return;

    const proto = Object.getPrototypeOf(me);
    const wrapGetter = (prop: "avatarDecoration" | "nameplate", pick: () => object | null) => {
        const original = Object.getOwnPropertyDescriptor(proto, prop);
        if (!original?.get) {
            logger.warn(`User record has no "${prop}" getter any more, that cosmetic will not show`);
            return;
        }

        Object.defineProperty(proto, prop, {
            ...original,
            get(this: User) {
                return (isMe(this.id) ? pick() : null) ?? original.get!.call(this);
            }
        });
        undo.push(() => Object.defineProperty(proto, prop, original));
    };

    wrapGetter("avatarDecoration", () => state.decoration);
    wrapGetter("nameplate", () => state.nameplate);

    wrapMethod(proto, "getAvatarURL", original => function (this: User, ...args) {
        return state.avatar && isMe(this.id) ? state.avatar : original.apply(this, args);
    });

    recordPatched = true;
}

function patchIconUtils() {
    // Uploaded decorations carry their image directly in `asset`
    wrapMethod(IconUtils, "getAvatarDecorationURL", original => function (this: unknown, ...args) {
        const decoration = args[0]?.avatarDecoration;
        return decoration?.skuId === CUSTOM_SKU_ID ? decoration.asset : original.apply(this, args);
    });

    wrapMethod(IconUtils, "getUserAvatarURL", original => function (this: unknown, ...args) {
        return state.avatar && isMe(args[0]?.id) ? state.avatar : original.apply(this, args);
    });
}

// Name styles sit in a plain field on the user record, so the signed-in
// user's record gets that one field swapped for an accessor when it is read.
const styledUsers = new WeakSet<object>();
const localStyles = new WeakSet<object>();
let styleCache: { version: number; value: object | null; } = { version: -1, value: null };

function localNameStyle() {
    if (styleCache.version !== stateVersion) {
        const s = state.nameStyle;
        const value = s && { fontId: s.fontId, effectId: s.effectId, font_id: s.fontId, effect_id: s.effectId, colors: s.colors };
        if (value) localStyles.add(value);
        styleCache = { version: stateVersion, value };
    }
    return styleCache.value;
}

function styleUser<T extends User | undefined>(user: T): T {
    if (!user || styledUsers.has(user) || !isMe(user.id)) return user;
    styledUsers.add(user);

    let real: any = user.displayNameStyles;
    if (real && localStyles.has(real)) real = null;

    try {
        Object.defineProperty(user, "displayNameStyles", {
            configurable: true,
            enumerable: true,
            get: () => (enabled ? localNameStyle() : null) ?? real,
            set: value => { real = value; }
        });
    } catch { }
    return user;
}

function patchUserStore() {
    const store = UserStore as any;
    const originalGetMe = store.getCurrentUser;
    if (typeof originalGetMe === "function") {
        getMe = () => originalGetMe.call(store);
        undo.push(() => { getMe = () => UserStore.getCurrentUser(); });
    }

    for (const key of ["getCurrentUser", "getUser"]) {
        wrapMethod(store, key, original => function (this: unknown, ...args) {
            return styleUser(original.apply(this, args));
        });
    }
}

// One stable copy per profile object, so React does not see a new profile on every read
const profileCopies = new WeakMap<object, { version: number; copy: any; }>();

function withLocalLook(profile: any) {
    if (!profile || !isMe(profile.userId)) return profile;

    const { effect, themeColors, badges } = state;
    if (!effect && !themeColors && !badges.length) return profile;

    const cached = profileCopies.get(profile);
    if (cached?.version === stateVersion) return cached.copy;

    const copy = Object.assign(Object.create(Object.getPrototypeOf(profile)), profile);
    if (effect) {
        copy.profileEffect = effect.config;
        copy.profileEffectId = effect.id ?? effect.config.id ?? profile.profileEffectId;
    }
    if (themeColors) copy.themeColors = themeColors;
    if (badges.length) {
        const real: Badge[] = profile.badges ?? [];
        copy.badges = [...real, ...badges.filter(b => !real.some(r => r.id === b.id))];
    }

    profileCopies.set(profile, { version: stateVersion, copy });
    return copy;
}

function patchProfileStore() {
    wrapMethod(UserProfileStore, "getUserProfile", original => function (this: unknown, ...args) {
        return withLocalLook(original.apply(this, args));
    });
}

export function refresh() {
    try {
        UserStore.emitChange();
        UserProfileStore.emitChange();
    } catch { }
}

const wearLocally: NavContextMenuPatchCallback = (children, { user, guildId }: { user?: User; guildId?: string; }) => {
    if (!user || isMe(user.id)) return;

    const from = `from ${user.username}`;
    const member: any = guildId ? GuildMemberStore.getMember(guildId, user.id) : null;
    const profile: any = UserProfileStore.getUserProfile(user.id);

    const decoration = member?.avatarDecoration ?? user.avatarDecoration;
    const nameplate: any = user.nameplate ?? user.collectibles?.nameplate;
    const style: any = user.displayNameStyles;
    const effect = profile?.profileEffect;
    const colors = profile?.themeColors;
    const badges: Badge[] = profile?.badges ?? [];

    const parts: Array<{ id: string; label: string; has: boolean; patch(): Partial<LocalState>; }> = [
        {
            id: "decoration", label: "Avatar Decoration", has: !!decoration,
            patch: () => ({ decoration: { asset: decoration.asset, skuId: decoration.skuId, name: from } })
        },
        {
            id: "nameplate", label: "Nameplate", has: !!nameplate,
            patch: () => ({ nameplate: { asset: nameplate.asset, skuId: nameplate.skuId, label: nameplate.label, palette: nameplate.palette, type: nameplate.type, name: from } })
        },
        {
            id: "style", label: "Name Style", has: !!style,
            patch: () => ({ nameStyle: { fontId: style.fontId ?? style.font_id, effectId: style.effectId ?? style.effect_id, colors: [...style.colors ?? []] } })
        },
        {
            id: "effect", label: "Profile Effect", has: !!effect,
            patch: () => ({ effect: { config: effect, id: profile.profileEffectId, name: from } })
        },
        {
            id: "colors", label: "Profile Colors", has: colors?.length === 2,
            patch: () => ({ themeColors: [colors[0], colors[1]] })
        },
        {
            id: "badges", label: "Badges", has: badges.length > 0,
            patch: () => ({ badges: badges.map(({ id, description, icon, link }) => ({ id, description, icon, link })) })
        }
    ];

    const wear = async (patch: Partial<LocalState>, what: string) => {
        await setState(patch);
        refresh();
        showToast({ text: `Wearing their ${what} locally`, variant: "success" });
    };

    const available = parts.filter(p => p.has);

    children.push(
        <Menu.MenuItem id="vc-local-cosmetics" label="Wear Locally">
            <Menu.MenuItem
                id="vc-local-cosmetics-all"
                label={profile ? "Everything" : "Everything (open their profile first for more)"}
                disabled={!available.length}
                action={() => wear(Object.assign({}, ...available.map(p => p.patch())), "whole look")}
            />
            <Menu.MenuSeparator />
            {parts.map(p => (
                <Menu.MenuItem
                    key={p.id}
                    id={`vc-local-cosmetics-${p.id}`}
                    label={p.label}
                    disabled={!p.has}
                    action={() => wear(p.patch(), p.label.toLowerCase())}
                />
            ))}
        </Menu.MenuItem>
    );
};

const settings = definePluginSettings({
    panel: {
        type: OptionType.COMPONENT,
        component: SettingsPanel
    }
});

const collect = (event: unknown) => void collectFromPayload(event);

export default definePlugin({
    name: "LocalCosmetics",
    description: "Wear any banner, avatar, decoration, nameplate, profile effect, colors, name style and badges on your own client only. Nobody else sees it.",
    authors: [{ name: "Star", id: 0n }],
    settings,

    patches: [
        // Same spot the built-in USRBG plugin uses for profile banners
        {
            find: ':"SHOULD_LOAD");',
            replacement: {
                match: /\i(?:\?)?.getPreviewBanner\(\i,\i,\i\)(?=.{0,100}"COMPLETE")/,
                replace: "$self.getLocalBanner(arguments[0])||$&"
            }
        },
        // Profile colors are read through this method. Returning early keeps it
        // compatible with FakeProfileThemes, which patches further down in it.
        {
            find: "}getPreviewThemeColors(",
            replacement: {
                match: /}getPreviewThemeColors\([^)]*\)\{/,
                replace: "$&const vcLocalColors=$self.getLocalThemeColors(this,arguments[0]);if(vcLocalColors)return vcLocalColors;"
            }
        }
    ],

    contextMenus: {
        "user-context": wearLocally
    },

    flux: {
        CONNECTION_OPEN: () => { if (enabled) patchUserRecord(); },
        // Everything the Shop and opened profiles load gets remembered for the pickers in settings
        COLLECTIBLES_CATEGORIES_FETCH_SUCCESS: collect,
        COLLECTIBLES_PRODUCT_FETCH_SUCCESS: collect,
        COLLECTIBLES_SHOP_HOME_FETCH_SUCCESS: collect,
        COLLECTIBLES_SHOP_TAB_LAYOUT_FETCH_SUCCESS: collect,
        USER_PROFILE_FETCH_SUCCESS: collect
    },

    getLocalBanner({ displayProfile }: { displayProfile?: { userId?: string; }; }) {
        if (state.banner && isMe(displayProfile?.userId)) return state.banner;
    },

    getLocalThemeColors(displayProfile: { userId?: string; } | undefined, pending: unknown) {
        // `pending` is set while Discord's own profile editor previews unsaved colors
        if (pending == null && state.themeColors && isMe(displayProfile?.userId)) return state.themeColors;
    },

    async start() {
        await loadState();
        enabled = true;
        patchUserStore();
        patchUserRecord();
        patchIconUtils();
        patchProfileStore();
        refresh();
    },

    stop() {
        enabled = false;
        for (const revert of undo.splice(0).reverse()) revert();
        recordPatched = false;
        refresh();
    }
});
