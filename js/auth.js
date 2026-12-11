//Hilfsfunktionen Login
    /*
alert("Login-Status: " + sessionStorage.getItem('isLoggedIn'))

if (sessionStorage.getItem('isLoggedIn') === null) {
    sessionStorage.setItem('isLoggedIn', 'false');
}*/

const Auth = {
    isLoggedIn() {
        return sessionStorage.getItem('isLoggedIn') === 'true';
    },
    login() { //zum Testen
        sessionStorage.setItem('isLoggedIn', 'true');
       // alert('Du wurdest angemeldet.')
    },
    logout() { //zum Testen
        sessionStorage.setItem('isLoggedIn', 'false');
        sessionStorage.removeItem('citiesData');
        sessionStorage.removeItem('favoritesMap');
        alert('Du wurdest abgemeldet.')
        location.reload();
    }
};

function logout(e) {
    e.preventDefault();
    Auth.logout();
}

//Navigation: eingeloggt -> "Abmelden" zeigen, ausgeloggt -> "Login" zeigen (auf allen Seiten)
document.addEventListener("DOMContentLoaded", () => {
    const loggedIn = Auth.isLoggedIn();
    document.getElementById("logout-button")?.classList.toggle("d-none", !loggedIn);
    document.getElementById("login-button")?.classList.toggle("d-none", loggedIn);
});

//Auth.login();
//Auth.logout(); 
