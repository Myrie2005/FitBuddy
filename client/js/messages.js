const CATEGORY_LABELS = {
    RUNNING: 'ריצה',
    WALKING: 'הליכה',
    STRENGTH: 'כוח וכושר',
    YOGA: 'יוגה ופילאטיס',
    BASKETBALL: 'כדורסל',
    FOOTBALL: 'כדורגל',
    TENNIS: 'טניס / פדל',
    CYCLING: 'רכיבת אופניים'
};

let activeTab = 'conversations';
let activeUserId = null;
let myUserId = null;

function formatTime(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    return d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

async function loadMe() {
    const me = await apiFetch('/api/users/me');
    myUserId = me.id;
}

async function loadConversations() {
    const listEl = document.getElementById('sidebar-list');
    listEl.innerHTML = '<div class="chat-empty">טוען שיחות...</div>';

    const convs = await apiFetch('/api/messages/conversations');
    if (!convs.length) {
        listEl.innerHTML = '<div class="chat-empty">עדיין אין שיחות. עברי ל"חיפוש אנשים" כדי להתחיל לדבר.</div>';
        return;
    }

    listEl.innerHTML = convs.map((c) => `
        <button type="button" class="chat-item ${c.user.id === activeUserId ? 'active' : ''}" data-user-id="${c.user.id}">
            <div class="chat-item-name">${escapeHtml(c.user.name)} ${c.user.isTrainer ? '• מאמן' : ''}</div>
            <div class="chat-item-sub">${escapeHtml(c.lastMessage)}</div>
        </button>
    `).join('');

    listEl.querySelectorAll('.chat-item').forEach((btn) => {
        btn.addEventListener('click', () => openChat(btn.dataset.userId));
    });
}

async function loadUsersSearch() {
    const listEl = document.getElementById('sidebar-list');
    listEl.innerHTML = '<div class="chat-empty">מחפש משתמשים...</div>';

    const params = new URLSearchParams();
    const q = document.getElementById('search-query').value.trim();
    const area = document.getElementById('search-area').value.trim();
    const category = document.getElementById('search-category').value;

    if (q) params.set('q', q);
    if (area) params.set('area', area);
    if (category) params.set('category', category);

    const queryStr = params.toString() ? `?${params.toString()}` : '';
    const users = await apiFetch(`/api/messages/users${queryStr}`);

    if (!users.length) {
        listEl.innerHTML = '<div class="chat-empty">לא נמצאו משתמשים מתאימים.</div>';
        return;
    }

    listEl.innerHTML = users.map((u) => {
        const sport = u.preferredCategory ? (CATEGORY_LABELS[u.preferredCategory] || u.preferredCategory) : '';
        const meta = [u.area, sport, u.isTrainer ? 'מאמן' : ''].filter(Boolean).join(' • ');
        return `
            <button type="button" class="chat-item ${u.id === activeUserId ? 'active' : ''}" data-user-id="${u.id}">
                <div class="chat-item-name">${escapeHtml(u.name)}</div>
                <div class="chat-item-sub">${escapeHtml(meta || 'משתמש רשום')}</div>
            </button>
        `;
    }).join('');

    listEl.querySelectorAll('.chat-item').forEach((btn) => {
        btn.addEventListener('click', () => openChat(btn.dataset.userId));
    });
}

async function openChat(userId) {
    activeUserId = userId;
    document.querySelectorAll('.chat-item').forEach((el) => {
        el.classList.toggle('active', el.dataset.userId === userId);
    });

    const headerEl = document.getElementById('chat-header');
    const boxEl = document.getElementById('messages-box');
    const formEl = document.getElementById('send-form');

    headerEl.textContent = 'טוען שיחה...';
    boxEl.innerHTML = '<div class="chat-empty">טוען הודעות...</div>';
    formEl.style.display = 'flex';

    try {
        const data = await apiFetch(`/api/messages/${userId}`);
        const sport = data.user.preferredCategory ? (CATEGORY_LABELS[data.user.preferredCategory] || data.user.preferredCategory) : '';
        const info = [data.user.area, sport].filter(Boolean).join(' | ');
        headerEl.textContent = info ? `${data.user.name} (${info})` : data.user.name;

        if (!data.messages.length) {
            boxEl.innerHTML = '<div class="chat-empty">אין עדיין הודעות בשיחה הזו. שלחי הודעה ראשונה!</div>';
            return;
        }

        boxEl.innerHTML = data.messages.map((m) => {
            const mine = m.senderId === myUserId;
            return `
                <div class="msg-bubble ${mine ? 'msg-mine' : 'msg-other'}">
                    <div>${escapeHtml(m.content)}</div>
                    <div class="msg-time">${formatTime(m.createdAt)}</div>
                </div>
            `;
        }).join('');

        boxEl.scrollTop = boxEl.scrollHeight;
    } catch (err) {
        headerEl.textContent = 'שגיאה';
        boxEl.innerHTML = `<div class="chat-empty">${escapeHtml(err.message || 'לא ניתן לפתוח את השיחה')}</div>`;
        formEl.style.display = 'none';
    }
}

async function handleSendMessage(e) {
    e.preventDefault();
    if (!activeUserId) return;

    const input = document.getElementById('message-input');
    const content = input.value.trim();
    if (!content) return;

    try {
        await apiFetch(`/api/messages/${activeUserId}`, {
            method: 'POST',
            body: JSON.stringify({ content })
        });
        input.value = '';
        await openChat(activeUserId);
        if (activeTab === 'conversations') {
            await loadConversations();
        }
    } catch (err) {
        alert(err.message || 'לא ניתן לשלוח הודעה');
    }
}

function setupEvents() {
    const tabConv = document.getElementById('tab-conversations');
    const tabSearch = document.getElementById('tab-search');
    const filtersEl = document.getElementById('search-filters');

    tabConv.addEventListener('click', async() => {
        activeTab = 'conversations';
        tabConv.classList.add('active');
        tabSearch.classList.remove('active');
        filtersEl.style.display = 'none';
        await loadConversations();
    });

    tabSearch.addEventListener('click', async() => {
        activeTab = 'search';
        tabSearch.classList.add('active');
        tabConv.classList.remove('active');
        filtersEl.style.display = 'block';
        await loadUsersSearch();
    });

    document.getElementById('search-query').addEventListener('input', loadUsersSearch);
    document.getElementById('search-area').addEventListener('input', loadUsersSearch);
    document.getElementById('search-category').addEventListener('change', loadUsersSearch);
    document.getElementById('send-form').addEventListener('submit', handleSendMessage);
}

(async function initMessagesPage() {
    if (typeof initNavbar === 'function') {
        initNavbar('messages');
    }

    if (!getAuthToken()) {
        document.getElementById('sidebar-list').innerHTML =
            '<div class="chat-empty">יש להתחבר כדי להשתמש בצ\'אט.<br><br><a href="auth.html">מעבר להתחברות</a></div>';
        document.getElementById('messages-box').innerHTML =
            '<div class="chat-empty">התחברי לחשבון שלך כדי לראות ולשלוח הודעות.</div>';
        return;
    }

    setupEvents();
    try {
        await loadMe();
        await loadConversations();
    } catch (err) {
        document.getElementById('sidebar-list').innerHTML =
            `<div class="chat-empty">${escapeHtml(err.message || 'שגיאה בטעינת הצ\'אט')}</div>`;
    }
})();