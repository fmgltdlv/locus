
// Check if user has admin access (dev or admin role)
async function checkAdminAccess() {
    if (!window.authModule || !window.authModule.isAuthenticated()) {
        window.location.href = 'index.html';
        return false;
    }

    if (!window.authModule.isDev() && !window.authModule.isAdmin()) {
        await appAlert('Access denied. Admin or dev privileges required.');
        window.location.href = 'index.html';
        return false;
    }

    return true;
}

var adminTabBadgePollTimer = null;
var adminTabBadgePollWanted = false;
var ADMIN_BADGE_POLL_MS = 120000;

function shouldRunAdminBackgroundPolls() {
    return !window.userActivity || window.userActivity.isActive();
}

function stopAdminTabBadgePollTimer() {
    if (adminTabBadgePollTimer) {
        clearInterval(adminTabBadgePollTimer);
        adminTabBadgePollTimer = null;
    }
}

function syncAdminTabBadgePoll() {
    if (!adminTabBadgePollWanted) {
        stopAdminTabBadgePollTimer();
        return;
    }
    if (!shouldRunAdminBackgroundPolls()) {
        stopAdminTabBadgePollTimer();
        return;
    }
    if (adminTabBadgePollTimer) return;
    void refreshAdminTabBadges();
    adminTabBadgePollTimer = setInterval(function () {
        if (!shouldRunAdminBackgroundPolls()) {
            stopAdminTabBadgePollTimer();
            return;
        }
        void refreshAdminTabBadges();
    }, ADMIN_BADGE_POLL_MS);
}

function startAdminTabBadgePoll() {
    adminTabBadgePollWanted = true;
    syncAdminTabBadgePoll();
}

function stopAdminTabBadgePoll() {
    adminTabBadgePollWanted = false;
    stopAdminTabBadgePollTimer();
}

/** Tabs visible only to users with global role `dev` (not org/global admins). */
const ADMIN_DEV_ONLY_TABS = ['serviceRequests', 'errors', 'aerialCatalog'];

/** Missing or failed load keeps the Public sharing tab visible. */
let showPublicSharingTab = true;
/** Missing or failed load keeps ticket actions available. */
let enableTicketActions = true;
/** Missing or failed load keeps Request Services available. */
let hideSiteDocumentation = false;
/** Missing or failed load keeps the guided tour off. */
let enableGuidedTour = false;
/** Missing or failed load keeps signup open. */
let closeSignups = false;

function syncAppSettingsForm() {
    const showCb = document.getElementById('showPublicSharingTabToggle');
    if (showCb) showCb.checked = isPublicSharingTabVisible();
    const ticketCb = document.getElementById('enableTicketActionsToggle');
    if (ticketCb) ticketCb.checked = enableTicketActions !== false;
    const siteCb = document.getElementById('hideSiteDocumentationToggle');
    if (siteCb) siteCb.checked = hideSiteDocumentation === true;
    const tourCb = document.getElementById('enableGuidedTourToggle');
    if (tourCb) tourCb.checked = enableGuidedTour === true;
    const signupCb = document.getElementById('closeSignupsToggle');
    if (signupCb) signupCb.checked = closeSignups === true;
}

function isPublicSharingTabVisible() {
    if (window.CORE_PRODUCT === true) return false;
    return showPublicSharingTab !== false;
}

function isAdminDevOnlyTab(tabName) {
    return ADMIN_DEV_ONLY_TABS.indexOf(tabName) !== -1;
}

function canAccessAdminDevTab(tabName) {
    if (
        window.CORE_PRODUCT === true &&
        (tabName === 'aerialCatalog' || tabName === 'serviceRequests')
    ) {
        return false;
    }
    return !!(window.authModule && window.authModule.isDev && window.authModule.isDev());
}

function getDefaultAdminTab() {
    return 'users';
}

/** Desktop tab badges + mobile section labels from GET /admin/inbox-counts */
async function refreshAdminTabBadges() {
    if (window.CORE_PRODUCT === true) return;
    if (!window.authModule || !window.authModule.isAuthenticated()) return;
    if (!window.authModule.isDev() && !window.authModule.isAdmin()) return;
    try {
        const data = await window.authModule.apiRequest('admin/inbox-counts');
        const sr = data.serviceRequestsNew != null ? Number(data.serviceRequestsNew) : 0;
        const err = Number(data.errorIncidents != null ? data.errorIncidents : 0) || 0;

        function applyTabBadge(tabKey, count) {
            const btn = document.querySelector('.admin-tab[data-tab="' + tabKey + '"]');
            const badge = btn ? btn.querySelector('.admin-tab-badge') : null;
            if (badge) {
                badge.hidden = false;
                badge.setAttribute('aria-hidden', 'false');
                badge.classList.toggle('admin-tab-badge--clear', count === 0);
                if (count > 0) {
                    badge.textContent = count > 99 ? '99+' : String(count);
                    badge.removeAttribute('title');
                } else {
                    badge.textContent = '';
                    badge.setAttribute('title', 'Nothing to resolve');
                }
            }
            if (btn) {
                const textEl = btn.querySelector('.admin-tab-text');
                const label = textEl ? textEl.textContent.trim() : tabKey;
                if (count > 0) {
                    btn.setAttribute('aria-label', label + ', ' + count + ' to resolve');
                } else {
                    btn.setAttribute('aria-label', label + ', nothing to resolve');
                }
            }
        }
        const badgeCounts = {};
        if (canAccessAdminDevTab('serviceRequests')) {
            applyTabBadge('serviceRequests', sr);
            badgeCounts.serviceRequests = sr;
        }
        if (canAccessAdminDevTab('errors')) {
            applyTabBadge('errors', err);
            badgeCounts.errors = err;
        }
        updateAdminMobileTabSelectBadges(badgeCounts);
    } catch (e) {
        /* ignore */
    }
}

function updateAdminMobileTabSelectBadges(counts) {
    const sel = document.getElementById('adminTabSelect');
    if (!sel) return;
    const baseLabels = {
        serviceRequests: 'Service Requests',
        errors: 'Errors'
    };
    for (let i = 0; i < sel.options.length; i++) {
        const opt = sel.options[i];
        const v = opt.value;
        if (!Object.prototype.hasOwnProperty.call(baseLabels, v)) continue;
        const c = Number(counts[v]) || 0;
        if (c > 0) {
            opt.textContent = baseLabels[v] + ' (' + (c > 99 ? '99+' : c) + ')';
        } else {
            opt.textContent = baseLabels[v] + ' (✓)';
        }
    }
}

// Switch tabs
function switchTab(tabName, clickedElement) {
    if (!tabName || typeof tabName !== 'string') return;
    if (tabName === 'publicSharing' && !isPublicSharingTabVisible()) {
        switchTab(getDefaultAdminTab(), null);
        return;
    }
    if (isAdminDevOnlyTab(tabName) && !canAccessAdminDevTab(tabName)) {
        switchTab(getDefaultAdminTab(), null);
        return;
    }

    document.querySelectorAll('.admin-tab').forEach(tab => {
        const match = tab.getAttribute('data-tab') === tabName;
        tab.classList.toggle('active', match);
        if (match) tab.setAttribute('aria-selected', 'true');
        else tab.setAttribute('aria-selected', 'false');
    });

    const tabSelect = document.getElementById('adminTabSelect');
    if (tabSelect && tabSelect.value !== tabName) {
        tabSelect.value = tabName;
    }

    // Update content panels - safe get so we never throw
    document.querySelectorAll('.admin-content').forEach(content => {
        content.classList.remove('active');
    });
    const contentPanel = document.getElementById(`${tabName}Tab`);
    if (contentPanel && contentPanel.classList) {
        contentPanel.classList.add('active');
    }

    // Load data for active tab
    if (tabName === 'users') {
        loadUsers();
    } else if (tabName === 'serviceRequests') {
        loadServiceRequests();
        requestAnimationFrame(() => {
            if (typeof invalidateAdminServiceRequestsMap === 'function') {
                invalidateAdminServiceRequestsMap();
            }
        });
    } else if (tabName === 'errors') {
        loadAdminErrors();
    } else if (tabName === 'publicSharing') {
        loadPublicSharingSettings();
    } else if (tabName === 'aerialCatalog') {
        if (window.authModule && window.authModule.isDev()) {
            loadAerialCatalog();
        }
    }
}

function applyPublicSharingTabVisibility(show) {
    showPublicSharingTab = show !== false;
    const btn = document.getElementById('adminTabPublicSharing');
    if (btn) {
        btn.classList.toggle('admin-tab-feature-hidden', !showPublicSharingTab);
        if (showPublicSharingTab) btn.removeAttribute('aria-hidden');
        else btn.setAttribute('aria-hidden', 'true');
    }
    const sel = document.getElementById('adminTabSelect');
    const selectWasSharing = !!(sel && sel.value === 'publicSharing');
    if (sel) {
        if (showPublicSharingTab) {
            let existing = null;
            for (let i = 0; i < sel.options.length; i++) {
                if (sel.options[i].value === 'publicSharing') existing = sel.options[i];
            }
            if (!existing) {
                const opt = document.createElement('option');
                opt.value = 'publicSharing';
                opt.textContent = 'Public sharing';
                sel.appendChild(opt);
            }
        } else {
            for (let i = sel.options.length - 1; i >= 0; i--) {
                if (sel.options[i].value === 'publicSharing') sel.remove(i);
            }
        }
    }
    if (!showPublicSharingTab) {
        const active = document.querySelector('.admin-tab.active');
        const activeName = active ? active.getAttribute('data-tab') : '';
        if (activeName === 'publicSharing' || selectWasSharing) {
            switchTab(getDefaultAdminTab(), null);
        }
    }
}

async function loadAppSettings() {
    const status = document.getElementById('appSettingsStatus');
    if (status) status.textContent = '';
    try {
        const data = await window.authModule.apiRequest('admin/app-settings');
        const show = !data || data.showPublicSharingTab !== false;
        applyPublicSharingTabVisibility(show);
        enableTicketActions = !data || data.enableTicketActions !== false;
        hideSiteDocumentation = !!(data && data.hideSiteDocumentation === true);
        enableGuidedTour = !!(data && data.enableGuidedTour === true);
        closeSignups = !!(data && data.closeSignups === true);
        syncAppSettingsForm();
    } catch (e) {
        applyPublicSharingTabVisibility(true);
        enableTicketActions = true;
        hideSiteDocumentation = false;
        enableGuidedTour = false;
        closeSignups = false;
        syncAppSettingsForm();
        if (status) {
            status.textContent = (e && e.message) || 'Could not load app settings. Public sharing stays visible.';
        }
    }
}

async function saveAppSettings() {
    const status = document.getElementById('appSettingsStatus');
    const cb = document.getElementById('showPublicSharingTabToggle');
    const ticketCb = document.getElementById('enableTicketActionsToggle');
    const siteCb = document.getElementById('hideSiteDocumentationToggle');
    const tourCb = document.getElementById('enableGuidedTourToggle');
    const signupCb = document.getElementById('closeSignupsToggle');
    const show = !!(cb && cb.checked);
    const ticketActions = !!(ticketCb && ticketCb.checked);
    const hideSite = !!(siteCb && siteCb.checked);
    const tourOn = !!(tourCb && tourCb.checked);
    const signupsClosed = !!(signupCb && signupCb.checked);
    if (status) status.textContent = '';
    try {
        await window.authModule.apiRequest('admin/app-settings', {
            method: 'PUT',
            body: JSON.stringify({
                showPublicSharingTab: show,
                enableTicketActions: ticketActions,
                hideSiteDocumentation: hideSite,
                enableGuidedTour: tourOn,
                closeSignups: signupsClosed,
            }),
        });
        applyPublicSharingTabVisibility(show);
        enableTicketActions = ticketActions;
        hideSiteDocumentation = hideSite;
        enableGuidedTour = tourOn;
        closeSignups = signupsClosed;
        if (typeof window.appAlert === 'function') await window.appAlert('App settings saved.');
    } catch (e) {
        const msg = (e && e.message) || 'Could not save app settings.';
        if (status) status.textContent = msg;
        if (typeof window.appAlert === 'function') await window.appAlert(msg);
    }
}

function canAdminCurrentOrgForSharing() {
    const orgId = getCurrentAdminOrgId();
    if (!orgId || !window.authModule) return false;
    if (window.authModule.isDev()) return true;
    const user = window.authModule.getCurrentUser();
    const adminIds = user && user.adminOrganizationIds;
    return Array.isArray(adminIds) && adminIds.includes(orgId);
}

async function loadPublicSharingSettings() {
    const orgId = getCurrentAdminOrgId();
    const panel = document.getElementById('publicSharingPanel');
    if (!panel) return;
    if (!orgId) {
        panel.innerHTML =
            '<p style="color:#666;">Public sharing uses your current organization.</p>';
        return;
    }
    if (!canAdminCurrentOrgForSharing()) {
        panel.innerHTML =
            '<p style="color:#666;">Only organization admins can change public sharing settings.</p>';
        return;
    }
    try {
        const org = await window.authModule.apiRequest(`${getAdminApiBase()}/organizations/${orgId}`);
        if (org && org.isPublicCatalog) {
            panel.innerHTML =
                '<p style="color:#666;">This is the Public Data catalog organization. Contributor sharing is configured on customer organizations, not here.</p>';
            return;
        }
        const shareChecked = org && org.shareToPublic ? 'checked' : '';
        const namedChecked = !org || org.publicIdentityMode !== 'anonymous' ? 'checked' : '';
        const anonChecked = org && org.publicIdentityMode === 'anonymous' ? 'checked' : '';
        panel.innerHTML =
            '<p style="font-size:0.85rem;color:#666;margin:0 0 1rem;">When enabled, all tickets from this organization are shared to the Public Data org. Photos and saved layers are shared per item (Make public). You must share to view public data from other organizations.</p>' +
            '<div class="admin-form-group"><label class="admin-form-label" style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;">' +
            `<input type="checkbox" id="publicShareToPublicToggle" ${shareChecked} />` +
            '<span>Share to public (includes all tickets)</span></label></div>' +
            '<div class="admin-form-group"><span class="admin-form-label">Public attribution</span>' +
            `<label style="margin-right:1rem;"><input type="radio" name="publicIdentityMode" value="named" ${namedChecked} /> Named</label>` +
            `<label><input type="radio" name="publicIdentityMode" value="anonymous" ${anonChecked} /> Anonymous</label></div>` +
            '<button type="button" class="admin-button admin-button-primary" onclick="savePublicSharingSettings()">Save</button>';
    } catch (e) {
        panel.innerHTML = `<p style="color:var(--app-danger);">${escapeAdminHtml(e.message || 'Failed to load settings')}</p>`;
    }
}

async function savePublicSharingSettings() {
    const orgId = getCurrentAdminOrgId();
    if (!orgId) return;
    const shareEl = document.getElementById('publicShareToPublicToggle');
    const modeEl = document.querySelector('input[name="publicIdentityMode"]:checked');
    const payload = {
        shareToPublic: !!(shareEl && shareEl.checked),
        publicIdentityMode: modeEl ? modeEl.value : 'named',
    };
    const orgUrl = `${getAdminApiBase()}/organizations/${orgId}`;
    try {
        try {
            await window.authModule.apiRequest(`${orgUrl}/public-sharing`, {
                method: 'PUT',
                body: JSON.stringify(payload),
            });
        } catch (e) {
            const msg = String(e && e.message || '');
            if (msg.includes('HTTP 404') || msg.toLowerCase().includes('not found')) {
                await window.authModule.apiRequest(orgUrl, {
                    method: 'PUT',
                    body: JSON.stringify(payload),
                });
            } else {
                throw e;
            }
        }
        await appAlert('Public sharing settings saved.');
        await loadPublicSharingSettings();
    } catch (e) {
        await appAlert(getAdminErrorMessage(e));
    }
}

window.loadPublicSharingSettings = loadPublicSharingSettings;
window.loadAppSettings = loadAppSettings;
window.saveAppSettings = saveAppSettings;
window.savePublicSharingSettings = savePublicSharingSettings;

