const foundry = {
  title: 'Orbital Foundry',
  pilots: {
    Atlas: ['Cinder orbit', 'Iron refinery', 'Refine mineral ore on the night side of Cinder.', '12,480', '+128 / min', 'Mk. II cargo ring', 72],
    Vega: ['Umber orbit', 'Alloy foundry', 'Cast alloys for the outer docking ring.', '8,360', '+96 / min', 'Thermal coupler', 43],
  },
}

const garden = {
  title: 'Tidal Terrarium',
  pilots: {
    Nova: ['Estuary station', 'Kelp nursery', 'Grow a new canopy in the blue-current habitat.', '4,620', '+64 / min', 'Nursery expansion', 58],
  },
}

const isGarden = new URLSearchParams(location.search).get('game') === 'terrarium'
const game = isGarden ? garden : foundry
const pilotSelect = document.getElementById('pilot')
const pilotKey = `idleproject-fictional:${game.title}`

document.title = game.title
document.documentElement.dataset.game = isGarden ? 'terrarium' : 'foundry'
document.getElementById('game').textContent = game.title

for (const name of Object.keys(game.pilots)) {
  pilotSelect.append(new Option(name, name))
}

const savedPilot = localStorage.getItem(pilotKey)
if (Object.hasOwn(game.pilots, savedPilot)) pilotSelect.value = savedPilot

function render() {
  const [station, operation, description, reserve, rate, job, progress] = game.pilots[pilotSelect.value]
  document.documentElement.dataset.pilot = pilotSelect.value
  document.getElementById('station').textContent = station
  document.getElementById('operation').textContent = operation
  document.getElementById('description').textContent = description
  document.getElementById('job').textContent = job
  document.getElementById('completion').textContent = `${progress}%`
  document.getElementById('progress').value = progress
  const metrics = [['Stockpile', reserve], ['Production', rate]]
  document.getElementById('telemetry').replaceChildren(...metrics.map(([label, value]) => {
    const metric = document.createElement('div')
    const term = document.createElement('dt')
    const data = document.createElement('dd')
    term.textContent = label
    data.textContent = value
    metric.append(term, data)
    return metric
  }))
}

pilotSelect.addEventListener('change', () => {
  localStorage.setItem(pilotKey, pilotSelect.value)
  render()
})
render()
