document.addEventListener("DOMContentLoaded", () => {
  const toggleBtn = document.getElementById("navToggle");
  const navMenu = document.getElementById("navMenu");

  toggleBtn.addEventListener("click", () => {
    const isOpen = navMenu.classList.toggle("is-open");
    toggleBtn.setAttribute("aria-expanded", isOpen);
  });

  const dropdownItems = document.querySelectorAll(".site-nav__item--dropdown");

  dropdownItems.forEach((item) => {
    const link = item.querySelector(".site-nav__link");
    link.addEventListener("click", (e) => {
      if (window.innerWidth <= 1023) {
        e.preventDefault();
        const isOpen = item.classList.contains("is-open");
        dropdownItems.forEach((other) => other.classList.remove("is-open"));
        if (!isOpen) item.classList.add("is-open");
      }
    });
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 1023) {
      navMenu.classList.remove("is-open");
      toggleBtn.setAttribute("aria-expanded", false);
      dropdownItems.forEach((item) => item.classList.remove("is-open"));
    }
  });
});
