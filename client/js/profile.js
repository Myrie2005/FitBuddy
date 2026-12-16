const CATEGORY_TO_HE = {
    RUNNING: 'ריצה',
    WALKING: 'הליכה',
    STRENGTH: 'כוח',
    YOGA: 'יוגה',
    BASKETBALL: 'כדורסל',
    FOOTBALL: 'כדורגל',
    TENNIS: 'טניס',
    CYCLING: 'אופניים'
};

const LEVEL_TO_HE = {
    ALL: 'לכולם',
    BEGINNER: 'מתחילים',
    INTERMEDIATE: 'בינוני',
    ADVANCED: 'מתקדמים'
};

let currentProfile = null;
let myWorkoutsCache = [];
let pendingAvatarUrl = undefined;
let pendingPostImageUrl = null;
let selectedStarRating = 5;

function isSafeImageUrl(url) {
    return typeof url === 'string' && (
        url.startsWith('data:image/') ||
        url.startsWith('https://') ||
        url.startsWith('http://')
    );
}

function renderAvatarElement(elem, avatarUrl, fallbackLetter) {
    if (!elem) return;
    elem.innerHTML = '';
    if (isSafeImageUrl(avatarUrl)) {
        elem.style.overflow = 'hidden';
        const img = document.createElement('img');
        img.src = avatarUrl;
        img.alt = 'תמונת פרופיל';
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = 'cover';
        img.style.borderRadius = '50%';
        elem.appendChild(img);
    } else {
        elem.textContent = fallbackLetter;
    }
}

function compressImageFile(file, maxSize = 400, quality = 0.82) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const img = new Image();
            img.onload = () => {
                let { width, height } = img;
                if (width > maxSize || height > maxSize) {
                    if (width > height) {
                        height = Math.round((height * maxSize) / width);
                        width = maxSize;
                    } else {
                        width = Math.round((width * maxSize) / height);
                        height = maxSize;
                    }
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/jpeg', quality));
            };
            img.onerror = () => reject(new Error('לא ניתן לקרוא את קובץ התמונה'));
            img.src = reader.result;
        };
        reader.onerror = () => reject(new Error('שגיאה בטעינת הקובץ'));
        reader.readAsDataURL(file);
    });
}

function formatWorkoutDateTime(isoString) {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) {
        return { isoDate: '', displayDate: '', timeStr: '' };
    }
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');

    return {
        isoDate: `${year}-${month}-${day}`,
        displayDate: `${day}/${month}/${year}`,
        timeStr: `${hours}:${minutes}`
    };
}

function renderProfileDetails(user) {
    currentProfile = user;

    const profileNameElem = document.getElementById('profile-user-name');
    const avatarElem = document.getElementById('profile-big-avatar');
    const navAvatarElem = document.getElementById('nav-avatar');
    const bioTextElem = document.getElementById('profile-bio-text');
    const locText = document.getElementById('loc-text');
    const levelText = document.getElementById('level-text');
    const sportText = document.getElementById('sport-text');
    const timeText = document.getElementById('time-text');

    const displayName = user.name || 'משתמש';
    const firstLetter = displayName.trim().charAt(0) || '?';

    if (profileNameElem) profileNameElem.textContent = displayName;
    renderAvatarElement(avatarElem, user.avatarUrl, firstLetter);
    renderAvatarElement(navAvatarElem, user.avatarUrl, firstLetter);

    const roleBadgeElem = document.getElementById('profile-role-badge');
    if (roleBadgeElem) {
        if (user.role === 'ADMIN') {
            roleBadgeElem.textContent = '🛡️ מנהלת מערכת';
            roleBadgeElem.style.background = '#fef3c7';
            roleBadgeElem.style.color = '#92400e';
        } else if (user.isTrainer) {
            roleBadgeElem.textContent = '🏅 מאמנת מוסמכת';
            roleBadgeElem.style.background = '#dcfce7';
            roleBadgeElem.style.color = '#166534';
        } else {
            roleBadgeElem.textContent = '🏃‍♀️ מתאמנת ב-FitBuddy';
            roleBadgeElem.style.background = '#e0e7ff';
            roleBadgeElem.style.color = '#3730a3';
        }
    }

    if (bioTextElem) {
        if (user.bio && user.bio.trim()) {
            bioTextElem.textContent = user.bio.trim();
            bioTextElem.style.color = '#475569';
        } else {
            bioTextElem.textContent = 'עדיין לא הוספת ביו — לחצי על "עריכת פרופיל" כדי לספר קצת על עצמך ✨';
            bioTextElem.style.color = '#94a3b8';
        }
    }

    if (locText) {
        locText.textContent = user.area || 'לא צוין';
    }
    if (levelText) {
        levelText.textContent = user.level ? (LEVEL_TO_HE[user.level] || user.level) : 'לא צוין';
    }
    if (sportText) {
        sportText.textContent = user.preferredCategory
            ? (CATEGORY_TO_HE[user.preferredCategory] || user.preferredCategory)
            : 'לא צוין';
    }
    if (timeText) {
        timeText.textContent = user.preferredTime || 'לא צוין';
    }
}

async function loadUserProfile() {
    try {
        const user = await apiFetch('/api/users/me');
        if (user && user.id) {
            sessionStorage.setItem('fitbuddy_user', JSON.stringify(user));
            renderProfileDetails(user);
            return user;
        }
    } catch (error) {
        console.error('Failed to load profile:', error);
        const fallbackUser = getCurrentUserData();
        if (fallbackUser) {
            renderProfileDetails(fallbackUser);
            return fallbackUser;
        }
    }
    return getCurrentUserData();
}

function renderMyPostsList(posts) {
    const container = document.getElementById('my-posts-list');
    if (!container) return;

    if (!posts || posts.length === 0) {
        container.innerHTML = '<p style="color:#64748b; font-size:0.92rem;">עדיין לא פרסמת פוסטים. העלי תמונה או כתבי עדכון מהאימון האחרון שלך! 💪</p>';
        return;
    }

    container.innerHTML = posts.map(post => {
        const authorName = post.author?.name || currentProfile?.name || 'משתמש';
        const firstLetter = authorName.trim().charAt(0) || '?';
        const { displayDate, timeStr } = formatWorkoutDateTime(post.createdAt);
        const safeId = escapeHTML(post.id);

        const avatarHTML = isSafeImageUrl(post.author?.avatarUrl)
            ? `<img src="${escapeHTML(post.author.avatarUrl)}" alt="" style="width:38px; height:38px; border-radius:50%; object-fit:cover;">`
            : `<div style="width:38px; height:38px; border-radius:50%; background:#e0e7ff; color:#3730a3; display:flex; align-items:center; justify-content:center; font-weight:700; font-size:0.95rem;">${escapeHTML(firstLetter)}</div>`;

        const captionHTML = post.caption
            ? `<p style="color:#1e293b; font-size:0.96rem; margin-top:10px; line-height:1.55; white-space:pre-line;">${escapeHTML(post.caption)}</p>`
            : '';

        const imageHTML = isSafeImageUrl(post.imageUrl)
            ? `<img src="${escapeHTML(post.imageUrl)}" alt="תמונה מהאימון" style="width:100%; max-height:360px; object-fit:cover; border-radius:12px; margin-top:10px; border:1px solid #e2e8f0;">`
            : '';

        return `
            <div style="background:white; border:1px solid #e2e8f0; border-radius:14px; padding:15px; margin-bottom:14px; box-shadow:0 2px 6px rgba(15,23,42,0.03);">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div style="display:flex; align-items:center; gap:10px;">
                        ${avatarHTML}
                        <div>
                            <div style="font-weight:700; color:#1e293b; font-size:0.96rem;">${escapeHTML(authorName)}</div>
                            <div style="font-size:0.8rem; color:#94a3b8;">📅 ${escapeHTML(displayDate)} • ⏰ ${escapeHTML(timeStr)}</div>
                        </div>
                    </div>
                    <button type="button" onclick="deleteMyPost('${safeId}')" style="background:#fee2e2; color:#dc2626; border:none; padding:6px 12px; border-radius:8px; font-size:0.82rem; font-weight:600; cursor:pointer;">🗑️ מחק</button>
                </div>
                ${captionHTML}
                ${imageHTML}
            </div>
        `;
    }).join('');
}

async function loadMyPosts() {
    const container = document.getElementById('my-posts-list');
    try {
        const posts = await apiFetch('/api/posts/me');
        renderMyPostsList(Array.isArray(posts) ? posts : []);
    } catch (error) {
        console.error('Failed to load posts:', error);
        if (container) {
            container.innerHTML = '<p style="color:#dc2626; font-size:0.9rem;">לא הצלחנו לטעון את הפוסטים כרגע.</p>';
        }
    }
}

window.deleteMyPost = async function (postId) {
    if (!confirm('למחוק את הפוסט לצמיתות?')) {
        return;
    }

    try {
        await apiFetch(`/api/posts/${encodeURIComponent(postId)}`, {
            method: 'DELETE'
        });
        await loadMyPosts();
    } catch (error) {
        alert(error.message || 'שגיאה במחיקת הפוסט');
    }
};

function updateStarPickerUI(rating) {
    selectedStarRating = rating;
    const buttons = document.querySelectorAll('#star-picker .star-btn');
    buttons.forEach(btn => {
        const val = Number(btn.dataset.rating);
        btn.style.opacity = val <= rating ? '1' : '0.3';
        btn.style.transform = val === rating ? 'scale(1.15)' : 'scale(1)';
    });
    const label = document.getElementById('selected-rating-label');
    if (label) {
        label.textContent = `${rating} מתוך 5`;
    }
}

function renderReviewsListHTML(reviews) {
    if (!reviews || reviews.length === 0) {
        return '<p style="color:#64748b; font-size:0.9rem;">עדיין לא התקבלו דירוגים או חוות דעת.</p>';
    }

    return reviews.map(r => {
        const authorName = r.author?.name || 'מתאמן/ת';
        const firstLetter = authorName.trim().charAt(0) || '?';
        const { displayDate } = formatWorkoutDateTime(r.updatedAt || r.createdAt);
        const stars = '⭐'.repeat(Math.max(1, Math.min(5, Number(r.rating) || 5)));
        const commentHTML = r.comment
            ? `<p style="color:#334155; font-size:0.92rem; margin-top:6px; line-height:1.45;">${escapeHTML(r.comment)}</p>`
            : '';

        const avatarHTML = isSafeImageUrl(r.author?.avatarUrl)
            ? `<img src="${escapeHTML(r.author.avatarUrl)}" alt="" style="width:34px; height:34px; border-radius:50%; object-fit:cover;">`
            : `<div style="width:34px; height:34px; border-radius:50%; background:#e0e7ff; color:#3730a3; display:flex; align-items:center; justify-content:center; font-weight:700; font-size:0.9rem;">${escapeHTML(firstLetter)}</div>`;

        return `
            <div style="background:white; border:1px solid #e2e8f0; border-radius:12px; padding:12px 14px; margin-bottom:10px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div style="display:flex; align-items:center; gap:10px;">
                        ${avatarHTML}
                        <div>
                            <div style="font-weight:700; color:#1e293b; font-size:0.95rem;">${escapeHTML(authorName)}</div>
                            <div style="font-size:0.78rem; color:#94a3b8;">${escapeHTML(displayDate)}</div>
                        </div>
                    </div>
                    <div style="font-size:0.95rem;">${stars}</div>
                </div>
                ${commentHTML}
            </div>
        `;
    }).join('');
}

async function loadMyRatingSummary(userId) {
    if (!userId) return;
    const ratingValEl = document.getElementById('profile-rating-value');
    const ratingLabelEl = document.getElementById('profile-rating-label');
    const container = document.getElementById('trainer-reviews-container');

    try {
        const data = await apiFetch(`/api/reviews/trainer/${encodeURIComponent(userId)}`);
        if (ratingValEl) {
            ratingValEl.textContent = data.count > 0 ? `${data.averageRating} ⭐` : 'חדש ⭐';
        }
        if (ratingLabelEl) {
            ratingLabelEl.textContent = data.count > 0 ? `דירוג (${data.count})` : 'דירוג';
        }
        if (container) {
            const header = `<div style="font-weight:700; color:#1e293b; margin-bottom:10px;">💬 חוות דעת שהתקבלו עליי (${data.count})</div>`;
            container.innerHTML = header + renderReviewsListHTML(data.reviews);
        }
    } catch (error) {
        console.error('Failed to load trainer reviews:', error);
        if (container) {
            container.innerHTML = '<p style="color:#64748b; font-size:0.9rem;">לא ניתן לטעון חוות דעת כרגע.</p>';
        }
    }
}

async function loadTrainersForReview(currentUserId) {
    const selectEl = document.getElementById('review-trainer-select');
    const submitBtn = document.getElementById('submit-review-btn');
    if (!selectEl) return;

    try {
        const trainers = await apiFetch('/api/reviews/trainers');
        const otherTrainers = (Array.isArray(trainers) ? trainers : []).filter(t => t.id !== currentUserId);

        if (otherTrainers.length === 0) {
            selectEl.innerHTML = '<option value="">אין כרגע מאמנים נוספים זמינים לדירוג</option>';
            if (submitBtn) submitBtn.disabled = true;
            return;
        }

        if (submitBtn) submitBtn.disabled = false;
        selectEl.innerHTML = '<option value="">-- בחרי מאמן/ת לדירוג --</option>' + otherTrainers.map(t => {
            const ratingStr = t.ratingCount > 0 ? ` (${t.averageRating} ⭐)` : ' (חדש)';
            const areaStr = t.area ? ` • ${t.area}` : '';
            return `<option value="${escapeHTML(t.id)}">${escapeHTML(t.name)}${escapeHTML(areaStr)}${escapeHTML(ratingStr)}</option>`;
        }).join('');

        const urlParams = new URLSearchParams(window.location.search);
        const preselectId = urlParams.get('rateTrainer');
        if (preselectId && otherTrainers.some(t => t.id === preselectId)) {
            selectEl.value = preselectId;
            const section = document.getElementById('reviews-section');
            if (section) section.scrollIntoView({ behavior: 'smooth' });
        }
    } catch (error) {
        console.error('Failed to load trainers list:', error);
        selectEl.innerHTML = '<option value="">שגיאה בטעינת רשימת המאמנים</option>';
    }
}

function renderMyWorkoutsList(organized, joined) {
    const container = document.getElementById('my-managed-workouts-list');
    const totalCountEl = document.getElementById('my-workouts-count');
    const organizedCountEl = document.getElementById('organized-workouts-count');

    const combined = [
        ...organized.map(w => ({ ...w, isOrganizer: true })),
        ...joined.map(w => ({ ...w, isOrganizer: false }))
    ];
    myWorkoutsCache = combined;

    if (totalCountEl) totalCountEl.textContent = combined.length;
    if (organizedCountEl) organizedCountEl.textContent = organized.length;

    if (!container) return;

    if (combined.length === 0) {
        container.innerHTML = '<p style="color:#64748b; font-size:0.95rem;">עדיין לא פתחת או נרשמת לפעילויות. לחצי על "+ צור פעילות" או חפשי אימון להצטרף אליו!</p>';
        return;
    }

    container.innerHTML = combined.map(w => {
        const { displayDate, timeStr } = formatWorkoutDateTime(w.startTime);
        const categoryHe = CATEGORY_TO_HE[w.category] || w.category;
        const levelHe = LEVEL_TO_HE[w.level] || w.level || 'לכולם';
        const organizerName = w.organizer?.name || 'מארגן';
        const notesHTML = w.description ? `<div class="card-notes">📝 ${escapeHTML(w.description)}</div>` : '';
        const safeId = escapeHTML(w.id);

        const actionButton = w.isOrganizer
            ? `<button type="button" class="btn-manage-activity" onclick="openManageModal('${safeId}')">נהל פעילות</button>`
            : `<button type="button" onclick="leaveWorkout('${safeId}')" style="width:100%; background:#fee2e2; color:#dc2626; padding:10px 18px; border-radius:10px; border:none; font-weight:700; font-size:0.92rem; cursor:pointer; margin-top:14px;">בטל השתתפות</button>`;

        const calendarItem = {
            title: w.title,
            location: w.location,
            notes: w.description || '',
            wazeUrl: w.wazeUrl || ''
        };

        return `
            <div class="my-workout-card">
                <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                    <div>
                        <div style="font-size:1.15rem; font-weight:700; color:#1e293b;">${escapeHTML(w.title)}</div>
                        <span class="card-tag" style="margin-top:4px;">${escapeHTML(categoryHe)}</span>
                        <span class="card-tag" style="margin-top:4px; margin-right:6px; background:${w.isOrganizer ? '#dcfce7' : '#f1f5f9'}; color:${w.isOrganizer ? '#166534' : '#475569'};">
                            ${w.isOrganizer ? '👑 מארגן' : '👤 משתתף (מארגן: ' + escapeHTML(organizerName) + ')'}
                        </span>
                    </div>
                    <span style="background:#e2e8f0; color:#475569; padding:3px 10px; border-radius:12px; font-size:0.8rem; font-weight:600;">${escapeHTML(levelHe)}</span>
                </div>
                <div class="card-details" style="margin-top:8px; font-size:0.88rem;">
                    <span>📅 ${escapeHTML(displayDate)} • ⏰ ${escapeHTML(timeStr)}</span>
                    <span>📍 ${escapeHTML(w.location)}</span>
                    <span>👥 ${w.participants ?? 0}/${w.maxParticipants} משתתפים</span>
                    <span>💳 ${w.cost > 0 ? escapeHTML(w.cost) + ' ₪' : 'חינם'}</span>
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:10px;">
                    <a href="${escapeHTML(getWazeLink(w))}" target="_blank" rel="noopener" class="waze-badge">🚗 פתח ב-Waze</a>
                    <a href="${escapeHTML(getGoogleCalendarLink(calendarItem))}" target="_blank" rel="noopener" class="waze-badge" style="background:#eef2ff; color:#4361ee;">📅 הוסף ליומן</a>
                    <button type="button" class="share-btn-mini" onclick="copyWorkoutInvite('${safeId}')">📲 הזמן חברים</button>
                </div>
                ${notesHTML}
                ${actionButton}
            </div>
        `;
    }).join('');
}

async function loadMyWorkouts() {
    const container = document.getElementById('my-managed-workouts-list');
    try {
        const result = await apiFetch('/api/users/me/workouts');
        renderMyWorkoutsList(result.organized || [], result.joined || []);
    } catch (error) {
        console.error('Failed to load user workouts:', error);
        if (container) {
            container.innerHTML = '<p style="color:#dc2626; font-size:0.95rem;">לא הצלחנו לטעון את הפעילויות כרגע. נסי לרענן את הדף.</p>';
        }
    }
}

window.copyWorkoutInvite = function (id) {
    const w = myWorkoutsCache.find(item => item.id === id);
    if (!w) return;

    const { displayDate, timeStr } = formatWorkoutDateTime(w.startTime);
    const categoryHe = CATEGORY_TO_HE[w.category] || w.category;
    const text = `🏃‍♂️ בואו להתאמן איתי ב-FitBuddy!\n📌 ${w.title} (${categoryHe})\n📅 ${displayDate} בשעה ${timeStr}\n📍 ${w.location}\n🚗 ניווט ב-Waze: ${getWazeLink(w)}`;

    navigator.clipboard.writeText(text).then(() => {
        alert('הזמנה לאימון הועתקה! אפשר להדביק ולשלוח בוואטסאפ 📲');
    });
};

window.leaveWorkout = async function (id) {
    try {
        await apiFetch(`/api/workouts/${encodeURIComponent(id)}/register`, {
            method: 'DELETE'
        });
        await loadMyWorkouts();
    } catch (error) {
        alert(error.message || 'לא ניתן לבטל השתתפות כרגע');
    }
};

let editLocationPicker = null;

window.openManageModal = function (id) {
    const w = myWorkoutsCache.find(item => item.id === id && item.isOrganizer);
    if (!w) return;

    const { isoDate, timeStr } = formatWorkoutDateTime(w.startTime);

    document.getElementById('edit-workout-id').value = w.id;
    document.getElementById('edit-w-title').value = w.title || '';
    document.getElementById('edit-w-category').value = w.category || 'RUNNING';
    document.getElementById('edit-w-level').value = w.level || 'ALL';
    document.getElementById('edit-w-date').value = isoDate;
    document.getElementById('edit-w-time').value = timeStr;
    document.getElementById('edit-w-location').value = w.location || '';
    document.getElementById('edit-w-waze').value = w.wazeUrl || '';
    document.getElementById('edit-w-max').value = w.maxParticipants || 12;
    document.getElementById('edit-w-cost').value = w.cost || 0;
    document.getElementById('edit-w-notes').value = w.description || '';

    document.getElementById('cancel-confirm-box').style.display = 'none';
    document.getElementById('manage-modal').style.display = 'flex';

    // Created on first open: Leaflet can't lay out a map inside a hidden modal.
    if (!editLocationPicker && typeof setupLocationPickerForm === 'function') {
        editLocationPicker = setupLocationPickerForm({
            mapId: 'edit-location-picker-map',
            inputId: 'edit-w-location',
            buttonId: 'edit-find-location-btn',
            hintId: 'edit-location-picker-hint'
        });
    }
    if (editLocationPicker) {
        editLocationPicker.refresh();
        const hasPoint = typeof w.lat === 'number' && typeof w.lng === 'number';
        editLocationPicker.setCoords(hasPoint ? L.latLng(w.lat, w.lng) : null);
    }
};

window.closeManageModal = function () {
    document.getElementById('manage-modal').style.display = 'none';
};

window.saveEditedWorkout = async function (e) {
    e.preventDefault();
    const id = document.getElementById('edit-workout-id').value;
    const dateVal = document.getElementById('edit-w-date').value;
    const timeVal = document.getElementById('edit-w-time').value;
    const wazeVal = document.getElementById('edit-w-waze').value.trim();
    const notesVal = document.getElementById('edit-w-notes').value.trim();

    const payload = {
        title: document.getElementById('edit-w-title').value.trim(),
        category: document.getElementById('edit-w-category').value,
        level: document.getElementById('edit-w-level').value,
        startTime: new Date(`${dateVal}T${timeVal}`).toISOString(),
        location: document.getElementById('edit-w-location').value.trim(),
        wazeUrl: wazeVal || null,
        maxParticipants: Number(document.getElementById('edit-w-max').value) || 12,
        cost: Number(document.getElementById('edit-w-cost').value) || 0,
        description: notesVal || null
    };

    if (editLocationPicker) {
        const coords = editLocationPicker.getCoords();
        payload.lat = coords ? coords.lat : null;
        payload.lng = coords ? coords.lng : null;
    }

    try {
        await apiFetch(`/api/workouts/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify(payload)
        });
        closeManageModal();
        await loadMyWorkouts();
    } catch (error) {
        alert(error.message || 'שגיאה בשמירת השינויים באימון');
    }
};

window.confirmDeleteWorkout = async function () {
    const id = document.getElementById('edit-workout-id').value;
    try {
        await apiFetch(`/api/workouts/${encodeURIComponent(id)}`, {
            method: 'DELETE'
        });
        closeManageModal();
        await loadMyWorkouts();
    } catch (error) {
        alert(error.message || 'שגיאה במחיקת הפעילות');
    }
};

document.addEventListener('DOMContentLoaded', async () => {
    if (!guardProtectedPage('יש להתחבר כדי לצפות בדשבורד ובפרופיל')) {
        return;
    }

    initNavbar('profile');
    updateStarPickerUI(5);

    document.querySelectorAll('#star-picker .star-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            updateStarPickerUI(Number(btn.dataset.rating));
        });
    });

    const editBtn = document.getElementById('edit-profile-btn');
    const saveBtn = document.getElementById('save-profile-btn');
    const cancelBtn = document.getElementById('cancel-profile-btn');
    const displaySection = document.getElementById('display-details');
    const editSection = document.getElementById('edit-form-section');

    const editAvatarFile = document.getElementById('edit-avatar-file');
    const editAvatarPreview = document.getElementById('edit-avatar-preview');
    const removeAvatarBtn = document.getElementById('remove-avatar-btn');
    const editName = document.getElementById('edit-name');
    const editBio = document.getElementById('edit-bio');
    const editLoc = document.getElementById('edit-loc');
    const editLevel = document.getElementById('edit-level');
    const editSport = document.getElementById('edit-sport');
    const editTime = document.getElementById('edit-time');

    if (editAvatarFile) {
        editAvatarFile.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
                const compressedDataUrl = await compressImageFile(file);
                pendingAvatarUrl = compressedDataUrl;
                if (editAvatarPreview) {
                    editAvatarPreview.src = compressedDataUrl;
                    editAvatarPreview.style.display = 'block';
                }
                if (removeAvatarBtn) {
                    removeAvatarBtn.style.display = 'inline-block';
                }
            } catch (err) {
                alert(err.message || 'לא הצלחנו לעבד את התמונה');
            }
        });
    }

    if (removeAvatarBtn) {
        removeAvatarBtn.addEventListener('click', () => {
            pendingAvatarUrl = null;
            if (editAvatarFile) editAvatarFile.value = '';
            if (editAvatarPreview) {
                editAvatarPreview.src = '';
                editAvatarPreview.style.display = 'none';
            }
            removeAvatarBtn.style.display = 'none';
        });
    }

    if (editBtn) {
        editBtn.addEventListener('click', () => {
            const profile = currentProfile || getCurrentUserData() || {};
            pendingAvatarUrl = undefined;
            if (editAvatarFile) editAvatarFile.value = '';

            if (isSafeImageUrl(profile.avatarUrl)) {
                if (editAvatarPreview) {
                    editAvatarPreview.src = profile.avatarUrl;
                    editAvatarPreview.style.display = 'block';
                }
                if (removeAvatarBtn) removeAvatarBtn.style.display = 'inline-block';
            } else {
                if (editAvatarPreview) {
                    editAvatarPreview.src = '';
                    editAvatarPreview.style.display = 'none';
                }
                if (removeAvatarBtn) removeAvatarBtn.style.display = 'none';
            }

            editName.value = profile.name || '';
            editBio.value = profile.bio || '';
            editLoc.value = profile.area || '';
            editLevel.value = profile.level || '';
            editSport.value = profile.preferredCategory || '';
            editTime.value = profile.preferredTime || '';

            displaySection.style.display = 'none';
            editBtn.style.display = 'none';
            editSection.style.display = 'block';
        });
    }

    if (cancelBtn) {
        cancelBtn.addEventListener('click', () => {
            pendingAvatarUrl = undefined;
            editSection.style.display = 'none';
            displaySection.style.display = 'flex';
            editBtn.style.display = 'inline-block';
        });
    }

    if (saveBtn) {
        saveBtn.addEventListener('click', async () => {
            const trimmedName = editName.value.trim();
            if (trimmedName.length < 2) {
                alert('השם חייב להכיל לפחות 2 תווים.');
                return;
            }

            const payload = {
                name: trimmedName,
                bio: editBio.value.trim() || null,
                area: editLoc.value.trim() || null,
                level: editLevel.value || null,
                preferredCategory: editSport.value || null,
                preferredTime: editTime.value.trim() || null
            };

            if (pendingAvatarUrl !== undefined) {
                payload.avatarUrl = pendingAvatarUrl;
            }

            saveBtn.disabled = true;
            saveBtn.textContent = 'שומר...';

            try {
                const updatedUser = await apiFetch('/api/users/me', {
                    method: 'PATCH',
                    body: JSON.stringify(payload)
                });

                pendingAvatarUrl = undefined;
                sessionStorage.setItem('fitbuddy_user', JSON.stringify(updatedUser));
                renderProfileDetails(updatedUser);

                editSection.style.display = 'none';
                displaySection.style.display = 'flex';
                editBtn.style.display = 'inline-block';
            } catch (error) {
                alert(error.message || 'שגיאה בשמירת פרטי הפרופיל');
            } finally {
                saveBtn.disabled = false;
                saveBtn.textContent = '💾 שמור פרטים';
            }
        });
    }

    // Post image selection & publishing
    const postImageFile = document.getElementById('post-image-file');
    const postImagePreview = document.getElementById('post-image-preview');
    const removePostImageBtn = document.getElementById('remove-post-image-btn');
    const publishPostBtn = document.getElementById('publish-post-btn');

    if (postImageFile) {
        postImageFile.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
                const compressedDataUrl = await compressImageFile(file, 900, 0.82);
                pendingPostImageUrl = compressedDataUrl;
                if (postImagePreview) {
                    postImagePreview.src = compressedDataUrl;
                    postImagePreview.style.display = 'block';
                }
                if (removePostImageBtn) {
                    removePostImageBtn.style.display = 'inline-block';
                }
            } catch (err) {
                alert(err.message || 'לא הצלחנו לעבד את התמונה');
            }
        });
    }

    if (removePostImageBtn) {
        removePostImageBtn.addEventListener('click', () => {
            pendingPostImageUrl = null;
            if (postImageFile) postImageFile.value = '';
            if (postImagePreview) {
                postImagePreview.src = '';
                postImagePreview.style.display = 'none';
            }
            removePostImageBtn.style.display = 'none';
        });
    }

    if (publishPostBtn) {
        publishPostBtn.addEventListener('click', async () => {
            const captionInput = document.getElementById('post-caption-input');
            const caption = captionInput ? captionInput.value.trim() : '';

            if (!caption && !pendingPostImageUrl) {
                alert('יש לכתוב טקסט או לבחור תמונה לפני פרסום הפוסט.');
                return;
            }

            publishPostBtn.disabled = true;
            publishPostBtn.textContent = 'מפרסם...';

            try {
                await apiFetch('/api/posts', {
                    method: 'POST',
                    body: JSON.stringify({
                        caption: caption || null,
                        imageUrl: pendingPostImageUrl || null
                    })
                });

                if (captionInput) captionInput.value = '';
                pendingPostImageUrl = null;
                if (postImageFile) postImageFile.value = '';
                if (postImagePreview) {
                    postImagePreview.src = '';
                    postImagePreview.style.display = 'none';
                }
                if (removePostImageBtn) removePostImageBtn.style.display = 'none';

                await loadMyPosts();
            } catch (error) {
                alert(error.message || 'שגיאה בפרסום הפוסט');
            } finally {
                publishPostBtn.disabled = false;
                publishPostBtn.textContent = '📸 פרסם פוסט';
            }
        });
    }

    const submitReviewBtn = document.getElementById('submit-review-btn');
    if (submitReviewBtn) {
        submitReviewBtn.addEventListener('click', async () => {
            const trainerId = document.getElementById('review-trainer-select')?.value;
            const comment = document.getElementById('review-comment-input')?.value.trim() || null;

            if (!trainerId) {
                alert('יש לבחור מאמן/ת מתוך הרשימה.');
                return;
            }

            submitReviewBtn.disabled = true;
            submitReviewBtn.textContent = 'שולח דירוג...';

            try {
                await apiFetch(`/api/reviews/trainer/${encodeURIComponent(trainerId)}`, {
                    method: 'POST',
                    body: JSON.stringify({
                        rating: selectedStarRating,
                        comment
                    })
                });

                document.getElementById('review-comment-input').value = '';
                alert('הדירוג והתגובה נשמרו בהצלחה! ⭐');
                await loadTrainersForReview(currentProfile?.id);
            } catch (error) {
                alert(error.message || 'שגיאה בשליחת הדירוג');
            } finally {
                submitReviewBtn.disabled = false;
                submitReviewBtn.textContent = '⭐ שלח דירוג ותגובה';
            }
        });
    }

    const user = await loadUserProfile();
    await Promise.all([
        loadMyWorkouts(),
        loadMyPosts(),
        loadMyRatingSummary(user?.id),
        loadTrainersForReview(user?.id)
    ]);
});