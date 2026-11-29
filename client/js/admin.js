
/* FitBuddy Admin Dashboard */

let adminUsers = [];
let currentAdmin = null;
let adminBusy = false;

// Initialize the admin dashboard
document.addEventListener('DOMContentLoaded', async () => {
    document.getElementById('admin-logout')
        .addEventListener('click', logoutUser);

    document.getElementById('user-search')
        .addEventListener('input', renderUsers);

    document.getElementById('user-filter')
        .addEventListener('change', renderUsers);

    document.getElementById('refresh-users')
        .addEventListener('click', loadAdminUsers);

    await initializeAdmin();
});

// Verify administrator permissions
async function initializeAdmin() {
    if (!guardProtectedPage(
        'יש להתחבר כדי להיכנס לממשק הניהול'
    )) {
        return;
    }

    try {
        currentAdmin = await refreshCurrentUser();

        if (!currentAdmin || currentAdmin.role !== 'ADMIN') {
            denyAdminAccess(
                'אין לך הרשאה להיכנס לממשק הניהול.'
            );
            return;
        }

        await loadAdminUsers();

    } catch (error) {
        handleAdminError(error);
    }
}

// Hide dashboard when access is denied
function denyAdminAccess(message) {
    adminUsers = [];
    currentAdmin = null;

    document.getElementById('users-table-body')
        .replaceChildren();

    document.getElementById('admin-loading').hidden = true;
    document.getElementById('admin-content').hidden = true;

    const errorElement =
        document.getElementById('admin-access-error');

    errorElement.textContent = message;
    errorElement.hidden = false;
}

// Load users from the server
async function loadAdminUsers() {
    if (adminBusy) return;

    adminBusy = true;
    setAdminBusy(true);

    try {
        const users = await apiFetch('/api/admin/users');

        if (!Array.isArray(users)) {
            throw new Error('Invalid users response');
        }

        adminUsers = users;

        updateStatistics();
        renderUsers();

        document.getElementById('admin-loading').hidden = true;
        document.getElementById('admin-access-error').hidden = true;
        document.getElementById('admin-content').hidden = false;

        showAdminMessage('רשימת המשתמשים מעודכנת.');

    } catch (error) {
        handleAdminError(error);
    } finally {
        adminBusy = false;
        setAdminBusy(false);
    }
}

// Update dashboard statistics
function updateStatistics() {
    document.getElementById('total-users').textContent =
        adminUsers.length;

    document.getElementById('total-trainees').textContent =
        adminUsers.filter(user =>
            user.role !== 'ADMIN' && !user.isTrainer
        ).length;

    document.getElementById('total-trainers').textContent =
        adminUsers.filter(user => user.isTrainer).length;

    document.getElementById('total-admins').textContent =
        adminUsers.filter(user => user.role === 'ADMIN').length;

    document.getElementById('total-blocked').textContent =
        adminUsers.filter(user => user.isBlocked).length;
}

// Search and filter users
function getFilteredUsers() {
    const search = document.getElementById('user-search')
        .value.trim().toLowerCase();

    const filter = document.getElementById('user-filter').value;

    return adminUsers.filter(user => {
        const matchesSearch =
            String(user.name || '').toLowerCase().includes(search) ||
            String(user.email || '').toLowerCase().includes(search);

        let matchesFilter = true;

        switch (filter) {
            case 'trainee':
                matchesFilter =
                    user.role !== 'ADMIN' && !user.isTrainer;
                break;

            case 'trainer':
                matchesFilter = user.isTrainer === true;
                break;

            case 'admin':
                matchesFilter = user.role === 'ADMIN';
                break;

            case 'blocked':
                matchesFilter = user.isBlocked === true;
                break;
        }

        return matchesSearch && matchesFilter;
    });
}

// Render the users table safely
function renderUsers() {
    const tbody = document.getElementById('users-table-body');
    const users = getFilteredUsers();

    tbody.replaceChildren();

    document.getElementById('no-users-message').hidden =
        users.length !== 0;

    users.forEach(user => {
        const row = document.createElement('tr');

        const nameCell = document.createElement('td');
        nameCell.textContent = user.name;

        if (user.id === currentAdmin?.id) {
            nameCell.textContent += ' (את/ה)';
        }

        row.appendChild(nameCell);

        const emailCell = document.createElement('td');
        emailCell.textContent = user.email;
        emailCell.dir = 'ltr';
        row.appendChild(emailCell);

        row.appendChild(createBadgeCell(
            user.role === 'ADMIN' ? 'מנהל מערכת' : 'משתמש',
            user.role === 'ADMIN' ? 'badge-admin' : 'badge-trainee'
        ));

        row.appendChild(createBadgeCell(
            user.isTrainer ? 'מאמן מאושר' : 'ללא הרשאה',
            user.isTrainer ? 'badge-trainer' : 'badge-trainee'
        ));

        row.appendChild(createBadgeCell(
            user.isBlocked ? 'חסום' : 'פעיל',
            user.isBlocked ? 'badge-blocked' : 'badge-active'
        ));

        const actionsCell = document.createElement('td');
        const actions = document.createElement('div');

        actions.className = 'admin-actions';

        if (user.role === 'ADMIN' ||
            user.id === currentAdmin?.id) {

            actions.textContent = 'חשבון מנהל מוגן';

        } else {
            const trainerButton = createActionButton(
                user.isTrainer ? 'בטל הרשאת מאמן' : 'אשר מאמן',
                user.isTrainer ? 'btn-revoke' : 'btn-approve',
                () => toggleTrainer(user)
            );

            const blockButton = createActionButton(
                user.isBlocked ? 'בטל חסימה' : 'חסום משתמש',
                user.isBlocked ? 'btn-unblock' : 'btn-block',
                () => toggleBlocked(user)
            );

            actions.append(trainerButton, blockButton);
        }

        actionsCell.appendChild(actions);
        row.appendChild(actionsCell);
        tbody.appendChild(row);
    });
}

// Create status labels
function createBadgeCell(text, className) {
    const cell = document.createElement('td');
    const badge = document.createElement('span');

    badge.className = `admin-badge ${className}`;
    badge.textContent = text;

    cell.appendChild(badge);

    return cell;
}

// Create action buttons
function createActionButton(text, className, handler) {
    const button = document.createElement('button');

    button.type = 'button';
    button.className = `admin-action-btn ${className}`;
    button.textContent = text;
    button.disabled = adminBusy;

    button.addEventListener('click', handler);

    return button;
}

// Approve or revoke trainer permissions
async function toggleTrainer(user) {
    if (adminBusy) return;

    const newStatus = !user.isTrainer;

    const message = newStatus
        ? `האם בדקת את תעודת ההסמכה של ${user.name} וברצונך לאשר הרשאת מאמן?`
        : `האם לבטל את הרשאת המאמן של ${user.name}?`;

    if (!window.confirm(message)) return;

    await updateAdminUser(
        user.id,
        { isTrainer: newStatus },
        newStatus
            ? 'הרשאת המאמן אושרה בהצלחה.'
            : 'הרשאת המאמן בוטלה בהצלחה.'
    );
}

// Block or unblock a user
async function toggleBlocked(user) {
    if (adminBusy) return;

    const newStatus = !user.isBlocked;

    const message = newStatus
        ? `האם לחסום את המשתמש ${user.name}?`
        : `האם לבטל את החסימה של ${user.name}?`;

    if (!window.confirm(message)) return;

    await updateAdminUser(
        user.id,
        { isBlocked: newStatus },
        newStatus
            ? 'המשתמש נחסם בהצלחה.'
            : 'חסימת המשתמש בוטלה בהצלחה.'
    );
}

// Send permission updates to the server
async function updateAdminUser(userId, changes, successMessage) {
    if (adminBusy) return;

    adminBusy = true;
    setAdminBusy(true);

    try {
        const updatedUser = await apiFetch(
            `/api/admin/users/${encodeURIComponent(userId)}`,
            {
                method: 'PATCH',
                body: JSON.stringify(changes)
            }
        );

        if (!updatedUser || updatedUser.id !== userId) {
            throw new Error('Invalid update response');
        }

        adminUsers = adminUsers.map(user =>
            user.id === userId
                ? { ...user, ...updatedUser }
                : user
        );

        updateStatistics();
        renderUsers();

        showAdminMessage(successMessage);

    } catch (error) {
        handleAdminError(error);
    } finally {
        adminBusy = false;
        setAdminBusy(false);
    }
}

// Prevent duplicate requests
function setAdminBusy(isBusy) {
    document.querySelectorAll('.admin-action-btn')
        .forEach(button => {
            button.disabled = isBusy;
        });

    document.getElementById('refresh-users').disabled = isBusy;
}

// Display operation messages
function showAdminMessage(message, isError = false) {
    const element = document.getElementById('admin-message');

    element.textContent = message;
    element.className = isError
        ? 'admin-error'
        : 'admin-success';
}

// Handle authentication and server errors
function handleAdminError(error) {
    if (error.status === 401) {
        clearAuthSession();

        denyAdminAccess(
            'פג תוקף ההתחברות. יש להתחבר מחדש.'
        );

        return;
    }

    if (error.status === 403) {
        denyAdminAccess(
            'אין לך הרשאת מנהל מערכת.'
        );

        return;
    }

    if (document.getElementById('admin-content').hidden) {
        denyAdminAccess(
            'לא ניתן לטעון את ממשק הניהול. נסו שוב מאוחר יותר.'
        );
    } else {
        showAdminMessage(
            'הפעולה נכשלה. יש לרענן את הרשימה ולנסות שוב.',
            true
        );
    }
}
