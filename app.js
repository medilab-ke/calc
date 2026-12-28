let DRUG_DATABASE = [], selectedDrug = null;

const drugSearch = document.getElementById("drugSearch");
const autocompleteList = document.getElementById("autocompleteList");
const patientWeight = document.getElementById("patientWeight");
const patientAge = document.getElementById("patientAge");
const ageUnit = document.getElementById("ageUnit");
const presetSelect = document.getElementById("presetSelect");
const stockMg = document.getElementById("stockMg");
const stockVol = document.getElementById("stockVol");
const stockUnit = document.getElementById("stockUnit");
const outputSection = document.getElementById("outputSection");

fetch("drugs.json?v=" + Date.now())
  .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
  .then(data => {
    DRUG_DATABASE = data;
    drugSearch.disabled = false;
    drugSearch.placeholder = "Search drugs (e.g. Paracetamol, Coartem, Amoxicillin)...";
  })
  .catch(err => { drugSearch.placeholder = "Error loading drugs.json: " + err.message; });

drugSearch.addEventListener("input", () => {
  const q = drugSearch.value.trim().toLowerCase();
  autocompleteList.innerHTML = "";
  if (!q) { autocompleteList.style.display = "none"; return; }
  const matches = DRUG_DATABASE.filter(d =>
    d.inn_name.toLowerCase().includes(q) ||
    d.aliases.some(a => a.toLowerCase().includes(q)) ||
    d.category.toLowerCase().includes(q)
  );
  if (!matches.length) {
    autocompleteList.innerHTML = `<div class="autocomplete-item"><small>No matching drug found.</small></div>`;
  } else {
    matches.forEach(d => {
      const div = document.createElement("div");
      div.className = "autocomplete-item";
      div.innerHTML = `<strong>${d.inn_name}</strong> <small>Brands: ${d.aliases.join(", ")} • ${d.category}</small>`;
      div.addEventListener("click", () => selectDrug(d));
      autocompleteList.appendChild(div);
    });
  }
  autocompleteList.style.display = "block";
});

document.addEventListener("click", e => {
  if (!e.target.closest(".search-wrapper")) autocompleteList.style.display = "none";
});

function selectDrug(drug) {
  selectedDrug = drug;
  drugSearch.value = drug.inn_name;
  autocompleteList.style.display = "none";
  presetSelect.innerHTML = `<option value="custom">-- Custom Concentration --</option>`;
  drug.presets.forEach((p, i) => {
    const opt = document.createElement("option");
    opt.value = i;
    opt.textContent = p.label;
    presetSelect.appendChild(opt);
  });
  if (drug.presets.length) { presetSelect.value = "0"; applyPreset(0); }
  renderMonograph(drug);
  calculateDose();
}

presetSelect.addEventListener("change", () => {
  if (presetSelect.value !== "custom" && selectedDrug) {
    applyPreset(parseInt(presetSelect.value, 10));
    calculateDose();
  }
});

function applyPreset(i) {
  const p = selectedDrug.presets[i];
  stockMg.value = p.mg; stockVol.value = p.vol; stockUnit.value = p.unit;
}

[patientWeight, patientAge, ageUnit, stockMg, stockVol, stockUnit].forEach(el => {
  el.addEventListener("input", calculateDose);
  el.addEventListener("change", calculateDose);
});

function calculateDose() {
  if (!selectedDrug) return;
  outputSection.classList.remove("hidden");
  const weight = parseFloat(patientWeight.value);
  const rawAge = parseFloat(patientAge.value);
  const ageInMonths = isNaN(rawAge) ? null : (ageUnit.value === "years" ? rawAge * 12 : rawAge);
  const mgPerUnit = parseFloat(stockMg.value);
  const volPerUnit = parseFloat(stockVol.value);
  const formUnit = stockUnit.value;
  const alertsContainer = document.getElementById("alertsContainer");
  alertsContainer.innerHTML = "";
  document.getElementById("selectedDrugHeader").textContent = `${selectedDrug.inn_name} (${selectedDrug.category})`;

  if (isNaN(weight) || weight <= 0) {
    document.getElementById("calculatedOutput").textContent = "Enter patient weight (kg)";
    document.getElementById("calculatedDetails").textContent = "Weight is required to compute safe pediatric/adult dosing.";
    return;
  }

  const isPediatric = ageInMonths !== null ? ageInMonths < 216 : weight < 40;
  let singleDoseMg = 0, freqHours = 8, ruleNote = "";

  if (ageInMonths !== null && selectedDrug.dosing.pediatric.min_age_months && ageInMonths < selectedDrug.dosing.pediatric.min_age_months) {
    addAlert("danger", `<strong>Age Restriction Warning:</strong> Minimum recommended age for ${selectedDrug.inn_name} is ${selectedDrug.dosing.pediatric.min_age_months} months.`);
  }
  if (isPediatric && selectedDrug.dosing.pediatric.pediatric_warning) {
    addAlert("danger", `<strong>Pediatric Precaution:</strong> ${selectedDrug.dosing.pediatric.pediatric_warning}`);
  }

  if (isPediatric) {
    const ped = selectedDrug.dosing.pediatric;
    freqHours = ped.frequency_hours;
    singleDoseMg = weight * ped.mg_per_kg_per_dose;
    ruleNote = `Pediatric weight-based rule: ${ped.mg_per_kg_per_dose} mg/kg every ${freqHours} hours.`;
    if (singleDoseMg > ped.max_single_mg) {
      singleDoseMg = ped.max_single_mg;
      addAlert("warn", `<strong>Max Dose Capped:</strong> Weight-based dose exceeded maximum single dose and was capped at <strong>${ped.max_single_mg} mg</strong>.`);
    }
  } else {
    const adult = selectedDrug.dosing.adult;
    freqHours = adult.frequency_hours;
    singleDoseMg = adult.fixed_single_mg;
    ruleNote = `Standard adult fixed dose: ${adult.fixed_single_mg} mg every ${freqHours} hours (Max ${adult.max_daily_mg} mg/24h).`;
    if (weight < 45) addAlert("warn", `<strong>Low Adult Weight Notice:</strong> Patient weighs under 45 kg. Consider weight-adjusted dosing to prevent toxicity.`);
  }

  const dosesPerDay = Math.round(24 / freqHours);
  const totalDailyMg = singleDoseMg * dosesPerDay;

  if (!isNaN(mgPerUnit) && mgPerUnit > 0 && !isNaN(volPerUnit) && volPerUnit > 0) {
    const amountToGive = (singleDoseMg / mgPerUnit) * volPerUnit;
    const roundedAmount = formUnit === "mL" ? amountToGive.toFixed(1) : amountToGive.toFixed(2);
    document.getElementById("calculatedOutput").textContent = `Give ${roundedAmount} ${formUnit} (${Math.round(singleDoseMg)} mg) every ${freqHours} hours`;
    document.getElementById("calculatedDetails").innerHTML = `<strong>Total Daily Dose:</strong> ${Math.round(totalDailyMg)} mg/day (${dosesPerDay} doses/24h) • <strong>Stock:</strong> ${mgPerUnit} mg per ${volPerUnit} ${formUnit}<br><span style="color:var(--muted)">${ruleNote}</span>`;
    if ((formUnit === "tablet" || formUnit === "capsule") && amountToGive % 0.5 !== 0) {
      addAlert("warn", `<strong>Formulation Notice:</strong> ${roundedAmount} ${formUnit} is an uneven fraction. Consider switching to an oral liquid/suspension for accurate dosing.`);
    }
  } else {
    document.getElementById("calculatedOutput").textContent = `Single Dose: ${Math.round(singleDoseMg)} mg every ${freqHours} hours`;
    document.getElementById("calculatedDetails").textContent = `Enter valid stock strength above to calculate exact mL or tablets.`;
  }
}

function addAlert(type, html) {
  const div = document.createElement("div");
  div.className = `alert alert-${type}`;
  div.innerHTML = html;
  document.getElementById("alertsContainer").appendChild(div);
}

function renderMonograph(drug) {
  document.getElementById("monographTitle").textContent = `Clinical Monograph: ${drug.inn_name}`;
  populateList("listIndications", drug.monograph.indications);
  populateList("listContraindications", drug.monograph.contraindications);
  populateList("listSideEffects", drug.monograph.side_effects);
  populateList("listAdverseEffects", drug.monograph.adverse_effects);
}

function populateList(id, items) {
  const ul = document.getElementById(id);
  ul.innerHTML = "";
  items.forEach(item => { const li = document.createElement("li"); li.textContent = item; ul.appendChild(li); });
}
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js")
      .then(() => console.log("Offline PWA Service Worker registered."))
      .catch(err => console.error("SW registration failed:", err));
  });
}
let deferredInstallPrompt = null;
const installBtn = document.getElementById("installAppBtn");

// Show button automatically when Android/Chrome/Edge detects installable PWA
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (installBtn) installBtn.style.display = "inline-flex";
});

// Handle button click
if (installBtn) {
  installBtn.addEventListener("click", async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      if (outcome === "accepted") {
        installBtn.style.display = "none";
      }
      deferredInstallPrompt = null;
    } else {
      alert("To install on iPhone/iPad: Tap the Safari 'Share' icon at the bottom and select 'Add to Home Screen'.");
    }
  });
}

// Hide button once installed
window.addEventListener("appinstalled", () => {
  if (installBtn) installBtn.style.display = "none";
  deferredInstallPrompt = null;
});

// Show button on iOS Safari so iPhone users also see installation instructions
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
const isStandalone = window.matchMedia("(display-mode: standalone)").matches;
if (isIOS && !isStandalone && installBtn) {
  installBtn.style.display = "inline-flex";
}
