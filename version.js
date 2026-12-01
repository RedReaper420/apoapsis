
export const APP_VERSION = "1.2.2";

window.apoapsis_version = () => { return APP_VERSION; };

Array.from(document.getElementsByClassName('version')).forEach(el => {
    el.innerText = APP_VERSION;
});
