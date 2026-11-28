(function () {
  const CURRENT_VERSION_CODE = 1;
  const VERSION_JSON_URL =
"https://gist.githubusercontent.com/bskthtm286-source/b7be7a30eefd9f5482556074a6722b45/raw/4fcf48330bd76da7311fc2efda2d91b94ac150d7/version.json";
  let loginScreenVisible = false;
  let checkInProgress = null;

  function showStatus(message) {
    if (typeof window.showToast === "function") {
      window.showToast(message);
      return;
    }
    window.alert(message);
  }

  async function checkForUpdate(manual) {
    const button = document.getElementById("btnCheckUpdates");
    if (button) {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      button.classList.add("update-checking");
    }

    try {
      const request = checkInProgress || (async function () {
        const urlWithNoCache = `${VERSION_JSON_URL}?t=${Date.now()}`;
        const response = await fetch(urlWithNoCache, { cache: "no-store" });
        if (!response.ok) {
          throw new Error(`فشل تحميل ملف الإصدار (${response.status})`);
        }

        const data = await response.json();
        const latestCode = Number(data.version_code);
        if (!Number.isFinite(latestCode)) {
          throw new Error("ملف الإصدار لا يحتوي على رقم إصدار صالح");
        }

        if (latestCode > CURRENT_VERSION_CODE) {
          showUpdateModal({
            versionName: data.version_name || `الإصدار ${latestCode}`,
            changelog: data.changelog || "يتوفر تحديث جديد للتطبيق.",
            apkUrl: data.apk_url || "",
            forceUpdate: Boolean(data.force_update),
          });
          return "update";
        }
        return "current";
      })();
      checkInProgress = request;

      const result = await request;
      if (manual && result === "current") {
        showStatus("أنت على أحدث إصدار");
      }
      return result;
    } catch (err) {
      console.warn("تعذر فحص التحديث:", err);
      if (manual) showStatus("تعذر التحقق من التحديث. حاول مرة أخرى.");
      return "unavailable";
    } finally {
      if (checkInProgress) checkInProgress = null;
      if (button) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
        button.classList.remove("update-checking");
      }
    }
  }

  function showUpdateModal({ versionName, changelog, apkUrl, forceUpdate }) {
    if (document.getElementById("app-update-overlay")) return;

    const overlay = document.createElement("div");
    overlay.id = "app-update-overlay";
    overlay.style.cssText = `
      position: fixed; inset: 0; z-index: 99999;
      background: rgba(0, 0, 0, 0.6);
      display: flex; align-items: center; justify-content: center;
      padding: 16px; font-family: 'Cairo', sans-serif; direction: rtl;
    `;

    const box = document.createElement("div");
    box.style.cssText = `
      background: var(--surface, #ffffff);
      color: var(--ink, #1e293b);
      border-radius: 14px; padding: 22px; max-width: 380px; width: 100%;
      box-shadow: 0 12px 30px rgba(0,0,0,0.25); text-align: right;
    `;

    const title = document.createElement("h3");
    title.textContent = `تحديث جديد متوفر (${versionName})`;
    title.style.cssText = "margin: 0 0 10px; font-size: 18px;";

    const notes = document.createElement("pre");
    notes.textContent = changelog;
    notes.style.cssText = `
      margin: 0 0 18px; white-space: pre-wrap; font-family: inherit;
      font-size: 14px; line-height: 1.6; opacity: 0.9;
    `;

    const actions = document.createElement("div");
    actions.style.cssText = "display: flex; gap: 10px; justify-content: flex-end;";

    if (!forceUpdate) {
      const laterBtn = document.createElement("button");
      laterBtn.type = "button";
      laterBtn.textContent = "لاحقاً";
      laterBtn.style.cssText = `
        padding: 9px 16px; border-radius: 8px; border: 1px solid #cbd5e1;
        background: transparent; color: inherit; cursor: pointer; font-family: inherit;
      `;
      laterBtn.onclick = () => overlay.remove();
      actions.appendChild(laterBtn);
    }

    const updateBtn = document.createElement("button");
    updateBtn.type = "button";
    updateBtn.textContent = "تحديث الآن";
    updateBtn.style.cssText = `
      padding: 9px 18px; border-radius: 8px; border: none;
      background: #0d7a69; color: #fff; font-weight: 600;
      cursor: pointer; font-family: inherit;
    `;
    updateBtn.onclick = () => {
      if (apkUrl) window.open(apkUrl, "_blank", "noopener,noreferrer");
    };
    actions.appendChild(updateBtn);

    box.appendChild(title);
    box.appendChild(notes);
    box.appendChild(actions);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
  }

  window.checkForAppUpdate = function (manual) {
    return checkForUpdate(Boolean(manual));
  };

  window.setAppLoginScreenVisible = function (visible) {
    if (!visible) {
      loginScreenVisible = false;
      return;
    }
    if (loginScreenVisible) return;
    loginScreenVisible = true;
    checkForUpdate(false);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      window.setAppLoginScreenVisible(Boolean(document.getElementById("salesAuthUsername")));
    });
  } else {
    window.setAppLoginScreenVisible(Boolean(document.getElementById("salesAuthUsername")));
  }
})();
