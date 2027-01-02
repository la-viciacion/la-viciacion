// Where the invitations of the app (the recap, the push notices, the profile) are shown: a place of the page's own, between
// the top bar and the content, so they never cover what the player came for nor whatever is opened over the page.
// One at a time: the first that has something to say keeps it until the next screen.

const INVITES = '.recap-invite, .push-invite, .profile-invite';

/** Is there an invitation on screen? */
export const noticeShown = () => Boolean(document.querySelector(INVITES));

export const showNotice = (el) => (document.getElementById('noticeSlot') ?? document.body).append(el);
