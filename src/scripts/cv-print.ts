document.querySelector<HTMLButtonElement>("[data-cv-print]")?.addEventListener("click", () => {
  window.print();
});
