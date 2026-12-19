/* Cuestionario de landing.html: de a una pregunta; al terminar muestra la web recomendada y arma el
   mensaje de WhatsApp con las respuestas. Los textos y precios están en el HTML. */
document.addEventListener('DOMContentLoaded', () => {
  const quiz = document.getElementById('cuestionario');
  if (!quiz) return;

  const preguntas = [...quiz.querySelectorAll('.lp-pregunta')];
  const resultados = [...quiz.querySelectorAll('.lp-resultado')];
  const enviar = quiz.querySelector('.lp-enviar');
  const volver = quiz.querySelector('.lp-volver');
  const paso = quiz.querySelector('.lp-paso');
  const tramos = [...quiz.querySelectorAll('.lp-barra i')];
  const respuestas = []; // el botón elegido en cada pregunta
  let actual = 0;

  const mostrar = (n) => {
    actual = n;
    const fin = n === preguntas.length;
    const web = fin ? respuestas.find((b) => b.dataset.web).dataset.web : null;
    const resultado = resultados.find((r) => r.dataset.web === web);

    preguntas.forEach((p, i) => { p.hidden = i !== n; });
    resultados.forEach((r) => { r.hidden = r !== resultado; });
    enviar.hidden = !fin;
    volver.hidden = n === 0;
    volver.textContent = fin ? 'Empezar de nuevo' : 'Volver';
    paso.textContent = fin ? 'Su resultado' : `Pregunta ${n + 1} de ${preguntas.length}`;
    tramos.forEach((t, i) => t.classList.toggle('es-hecho', i <= n));

    if (fin) {
      const [negocio, objetivo, plazo] = respuestas.map((b) => b.dataset.frase);
      const precio = resultado.querySelector('.lp-precio').textContent.trim();
      const mensaje = `Hola, ${negocio}, ${objetivo} y ${plazo}. Me interesa ${resultado.dataset.nombre} (${precio}).`;
      enviar.href = `https://wa.me/5493517732496?text=${encodeURIComponent(mensaje)}`;
    }

    // El lector de pantalla y la vista siguen a lo que cambió
    (resultado || preguntas[n]).querySelector('h2').focus({ preventScroll: true });
    quiz.scrollIntoView({ block: 'nearest' });
  };

  preguntas.forEach((pregunta, i) => {
    pregunta.addEventListener('click', (e) => {
      const opcion = e.target.closest('button');
      if (!opcion) return;
      respuestas[i] = opcion;
      mostrar(i + 1);
    });
  });

  volver.addEventListener('click', () => mostrar(actual === preguntas.length ? 0 : actual - 1));
});
