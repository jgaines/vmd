(() => {
  function sameItem(a, b) {
    return a && b && a.filePath === b.filePath && a.hash === b.hash;
  }

  window.createHistory = function createHistory() {
    let historyData = [];
    let currentPosition = null;
    const listeners = [];

    function current() {
      if (!historyData.length) {
        return null;
      }

      return historyData[currentPosition];
    }

    function notifyListeners() {
      listeners.slice().forEach(listener => listener());
    }

    function cut() {
      if (currentPosition !== null) {
        historyData = historyData.slice(0, currentPosition + 1);
      }
    }

    function push(item) {
      if (sameItem(current(), item)) {
        return item;
      }

      cut();
      historyData.push(item);
      currentPosition = historyData.length - 1;
      notifyListeners();
      return item;
    }

    function canGoBack(steps = 1) {
      return currentPosition - steps >= 0;
    }

    function canGoForward(steps = 1) {
      return currentPosition + steps <= historyData.length - 1;
    }

    function back(steps = 1) {
      if (canGoBack(steps)) {
        currentPosition -= steps;
        notifyListeners();
      }
      return current();
    }

    function forward(steps = 1) {
      if (canGoForward(steps)) {
        currentPosition += steps;
        notifyListeners();
      }
      return current();
    }

    function subscribe(listener) {
      listeners.push(listener);
    }

    return {
      back,
      canGoBack,
      canGoForward,
      current,
      forward,
      push,
      subscribe,
    };
  };
})();
