// Lógica principal de la cámara y galería
const openCameraBtn = document.getElementById('openCamera');
const switchCameraBtn = document.getElementById('switchCamera');
const cameraContainer = document.getElementById('cameraContainer');
const video = document.getElementById('video');
const takePhotoBtn = document.getElementById('takePhoto');
const closeCameraBtn = document.getElementById('closeCamera');
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
// Nota: la vista previa individual y botones de descarga/descartar han sido removidos.
// No referenciamos elementos que ya no existen en el DOM.
const photoContainer = null;
const photoGallery = document.getElementById('photoGallery');
const messageEl = document.getElementById('message');

let stream = null;
let usingFrontCamera = false;
let currentDeviceId = null; // para elegir dispositivo específico

const STORAGE_KEY = 'pwa-camara-photos-v1';

// IndexedDB config (más espacio que localStorage)
const DB_NAME = 'camara-db';
const DB_STORE = 'photos';

function openDB(){
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('IndexedDB no soportado'));
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = function(){
      const db = request.result;
      if(!db.objectStoreNames.contains(DB_STORE)){
        db.createObjectStore(DB_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = function(){ resolve(request.result); };
    request.onerror = function(){ reject(request.error); };
  });
}

function idbAddPhoto(obj){
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    const store = tx.objectStore(DB_STORE);
    const req = store.put(obj);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  }));
}

function idbGetAll(){
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readonly');
    const store = tx.objectStore(DB_STORE);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  }));
}

function idbDelete(id){
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    const store = tx.objectStore(DB_STORE);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  }));
}

function showMessage(text, type='info', timeout=3000){
  messageEl.textContent = text;
  messageEl.className = `message show ${type}`;
  if(timeout>0){
    setTimeout(()=>{ messageEl.className = 'message'; }, timeout);
  }
}

// Helper: actualizar visibilidad de la galería y contador
async function updateGalleryVisibility(){
  const photos = await loadPhotos();
  const gallery = document.getElementById('gallerySection');
  const countEl = document.getElementById('photoCount');
  if(!gallery || !countEl) return;
  if(photos.length > 0){
    gallery.style.display = 'block';
    countEl.textContent = String(photos.length);
  } else {
    gallery.style.display = 'none';
    countEl.textContent = '0';
  }
}

async function hasFrontCamera(){
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return false;
  try{
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.some(d => d.kind === 'videoinput' && /front|user/i.test(d.label));
  }catch(e){
    return false;
  }
}

async function getVideoConstraints(){
  const constraints = { video: true, audio: false };
  if (currentDeviceId) {
    constraints.video = { deviceId: { exact: currentDeviceId } };
  } else {
    constraints.video = {
      facingMode: usingFrontCamera ? 'user' : { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 960 }
    };
  }
  return constraints;
}

async function openCamera(){
  try{
    const constraints = await getVideoConstraints();
    stream = await navigator.mediaDevices.getUserMedia(constraints);
    video.srcObject = stream;
    cameraContainer.style.display = 'block';
    openCameraBtn.textContent = 'Cámara Abierta';
    openCameraBtn.disabled = true;
    switchCameraBtn.style.display = 'block';

    // Intentar detectar deviceId del track activo
    const videoTrack = stream.getVideoTracks()[0];
    if(videoTrack && videoTrack.getSettings){
      const s = videoTrack.getSettings();
      if(s.deviceId) currentDeviceId = s.deviceId;
    }

    showMessage('Cámara activa', 'success', 1500);
  }catch(err){
    console.error('Error abriendo cámara', err);
    showMessage('No se pudo acceder a la cámara. Revisa permisos.', 'error', 5000);
  }
}

function closeCamera(){
  if(stream){
    stream.getTracks().forEach(t => t.stop());
    stream = null;
  }
  video.srcObject = null;
  cameraContainer.style.display = 'none';
  openCameraBtn.textContent = 'Abrir Cámara';
  openCameraBtn.disabled = false;
  switchCameraBtn.style.display = 'none';
}

function resizeCanvasToVideo(){
  const w = video.videoWidth || 640;
  const h = video.videoHeight || 480;
  canvas.width = w;
  canvas.height = h;
}

async function takePhoto(){
  if(!stream){
    showMessage('Primero abre la cámara', 'error');
    return;
  }
  resizeCanvasToVideo();
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  // Seguir el tip del profe: generar Blob a partir del canvas y guardar el blob en IndexedDB
  try{
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('No se pudo generar el blob de la imagen');
    console.log('takePhoto: blob size', blob.size);
    await savePhoto(blob);
    showMessage('Foto tomada y guardada en la galería', 'success', 1400);
  }catch(e){
    console.error('Error al guardar foto (IDB/blobs):', e);
    showMessage('No se pudo guardar la foto.', 'error', 4000);
  }
}

// preview/discard handlers removed per diseño: fotos van directamente a la galería


async function savePhoto(content){
  // Guarda usando IndexedDB (más espacio). Devuelve una promesa.
  const photo = { id: Date.now() };
  if (content instanceof Blob) {
    photo.blob = content;
  } else if (typeof content === 'string') {
    photo.dataUrl = content; // legacy
  } else {
    throw new Error('Contenido de foto inválido');
  }
  await idbAddPhoto(photo);
  await renderGallery();
  await updateGalleryVisibility();
}

async function loadPhotos(){
  try{
    const arr = await idbGetAll();
    // order descendente por id (más reciente primero)
    return arr.sort((a,b)=>b.id - a.id);
  }catch(e){
    console.error('Error leyendo fotos de IndexedDB', e);
    return [];
  }
}

async function deletePhoto(id){
  try{
    await idbDelete(id);
    await renderGallery();
    await updateGalleryVisibility();
  }catch(e){
    console.error('Error eliminando foto', e);
    showMessage('No se pudo eliminar la foto', 'error', 3000);
  }
}

function downloadBlob(dataUrl, filename='photo.png'){
  // dataUrl ya es base64, usar link de descarga
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

async function renderGallery(){
  const photos = await loadPhotos();
  photoGallery.innerHTML = '';
  photos.forEach(p => {
    const item = document.createElement('div');
    item.className = 'photo-item';
    const img = document.createElement('img');
    let src = '';
    let createdObjectUrl = false;
    if (p.dataUrl) {
      src = p.dataUrl;
    } else if (p.blob) {
      src = URL.createObjectURL(p.blob);
      createdObjectUrl = true;
    }
    img.src = src;
    img.alt = 'Foto';
    if (createdObjectUrl) {
      img.onload = () => { try{ URL.revokeObjectURL(src); }catch(e){} };
    }
    item.appendChild(img);

    const del = document.createElement('button');
    del.className = 'delete-photo-btn';
    del.title = 'Eliminar';
    del.textContent = '✕';
    // delete removed from UI, keep function for programmatic use if needed
    // item.appendChild(del);

    // Al hacer clic en la tarjeta, abrir la imagen en una pestaña nueva
    item.addEventListener('click', ()=>{
      try{
        if (p.dataUrl) {
          window.open(p.dataUrl, '_blank');
        } else if (p.blob) {
          const url = URL.createObjectURL(p.blob);
          window.open(url, '_blank');
        }
      }catch(e){
        console.warn('No se pudo abrir imagen en nueva pestaña', e);
      }
    });

    photoGallery.appendChild(item);
  });
}

async function switchCamera(){
  // Intentar alternar entre 'user' y 'environment' o entre deviceIds si es posible
  if(!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices){
    showMessage('API de dispositivos no soportada', 'error');
    return;
  }

  try{
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoInputs = devices.filter(d => d.kind === 'videoinput');
    if(videoInputs.length <= 1){
      showMessage('No hay otra cámara disponible', 'info');
      return;
    }

    // Si tenemos currentDeviceId, buscar el siguiente device
    let nextDeviceId = null;
    if(currentDeviceId){
      const idx = videoInputs.findIndex(d => d.deviceId === currentDeviceId);
      const nextIdx = (idx + 1) % videoInputs.length;
      nextDeviceId = videoInputs[nextIdx].deviceId;
    } else {
      // elegir el primero que no sea el actual track
      const activeLabel = stream && stream.getVideoTracks()[0] ? stream.getVideoTracks()[0].label : '';
      const alt = videoInputs.find(d => d.label !== activeLabel) || videoInputs[0];
      nextDeviceId = alt.deviceId;
    }

    currentDeviceId = nextDeviceId;
    usingFrontCamera = /front|user/i.test(videoInputs.find(d => d.deviceId===currentDeviceId).label || '')

    // Reiniciar stream con nuevo deviceId
    if(stream) closeCamera();
    await openCamera();
  }catch(e){
    console.error('Error cambiando cámara', e);
    showMessage('No se pudo cambiar de cámara', 'error');
  }
}

// Event listeners
openCameraBtn.addEventListener('click', openCamera);
if (closeCameraBtn) {
  closeCameraBtn.addEventListener('click', closeCamera);
}
takePhotoBtn.addEventListener('click', takePhoto);
// discardPhotoBtn and discardPhoto were removed from the UI; no listener
switchCameraBtn.addEventListener('click', switchCamera);

window.addEventListener('beforeunload', () => { if(stream) closeCamera(); });

// Inicializar al cargar
(async function init(){
  await renderGallery();
  await updateGalleryVisibility();
  // Mostrar botón de switch si hay más de una cámara
  const hasFront = await hasFrontCamera();
  // Si hay más de una cámara, mostramos el botón al abrir la cámara.
  if(hasFront){
    // mantener oculto hasta que la cámara esté activa (openCamera mostrará)
    switchCameraBtn.style.display = 'none';
  } else {
    switchCameraBtn.style.display = 'none';
  }
})();
