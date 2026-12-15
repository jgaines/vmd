(() => {
  const zoom = {
    init(initialZoom) {
      this.currentZoom = initialZoom ? +initialZoom : 1;
      this.update();
      return this;
    },

    update() {
      document.body.style.zoom = this.currentZoom;
    },

    zoomIn() {
      this.currentZoom += 0.1;
      this.update();
    },

    zoomOut() {
      this.currentZoom -= 0.1;
      this.update();
    },

    reset() {
      this.currentZoom = 1;
      this.update();
    },
  };

  window.createZoom = initialZoom => zoom.init(initialZoom);
})();
