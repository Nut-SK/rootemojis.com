// Runs in <head> before paint. The site is dark only, and the Christmas look is always on.
// To switch the Christmas look off after the holidays, delete the line that adds the class "xmas".
(function () {
  document.documentElement.dataset.theme = "dark";
  try { localStorage.removeItem("theme"); localStorage.removeItem("xmas"); } catch (e) {}
  document.documentElement.classList.add("xmas");
})();
