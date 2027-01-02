// What the page on screen is about (the game or the player of its address), for whoever talks about the page without being
// part of it: the assistant offers questions on it. It counts only while the address is still the one it was said for.

let said = null;

export const setPageSubject = (name) => { said = { hash: location.hash, name }; };

export const pageSubject = () => (said && said.hash === location.hash ? said.name : '');
