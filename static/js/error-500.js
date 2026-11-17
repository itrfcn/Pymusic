/* 脚本来源：templates/500.html */
const stackContainer = document.querySelector('.stack-container');
const cardNodes = document.querySelectorAll('.card-container');
const perspecNodes = document.querySelectorAll('.perspec');
const perspec = document.querySelector('.perspec');
const card = document.querySelector('.card');

let counter = stackContainer.children.length;

//生成随机数的函数
function randomIntFromInterval(min, max) {
  return Math.floor(Math.random() * (max - min + 1) + min);
}

card.addEventListener('animationend', function () {
  perspecNodes.forEach(function (elem, index) {
    elem.classList.add('explode');
  });
});

perspec.addEventListener('animationend', function (e) {
  if (e.animationName === 'explode') {
    cardNodes.forEach(function (elem, index) {

      //添加悬停动画类
      elem.classList.add('pokeup');

      //添加事件列表以在单击时投掷卡片
      elem.addEventListener('click', function () {
        let updown = [800, -800]
        let randomY = updown[Math.floor(Math.random() * updown.length)];
        let randomX = Math.floor(Math.random() * 1000) - 1000;
        elem.style.transform = `translate(${randomX}px, ${randomY}px) rotate(-540deg)`
        elem.style.transition = "transform 1s ease, opacity 2s";
        elem.style.opacity = "0";
        counter--;
        if (counter === 0) {
          stackContainer.style.width = "0";
          stackContainer.style.height = "0";
        }
      });

      //生成4到10之间的随机代码行，并添加到每张卡上
      let numLines = randomIntFromInterval(5, 10);

      //循环遍历并将它们添加到DOM中
      for (let index = 0; index < numLines; index++) {
        let lineLength = randomIntFromInterval(25, 97);
        var node = document.createElement("li");
        node.classList.add('node-' + index);
        elem.querySelector('.code ul').appendChild(node).setAttribute('style', '--linelength: ' + lineLength + '%;');


        if (index == 0) {
          elem.querySelector('.code ul .node-' + index).classList.add('writeLine');
        } else {
          elem.querySelector('.code ul .node-' + (index - 1)).addEventListener('animationend', function (e) {
            elem.querySelector('.code ul .node-' + index).classList.add('writeLine');
          });
        }
      }
    });
  }
});
