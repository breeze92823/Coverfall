// The player's Bloxity character for the hub: the shared base rig (player.glb) dressed with
// everything the player has equipped on Bloxity (skin with face / shirt / pants, replaced
// head / torso / arm / leg parts, hats, hair, masks, back / neck / chest / waist items) and
// scaled by their body proportions. It shows the procedural stand-in at once and swaps in the
// real rig when it has loaded; it reloads when the player edits their avatar in the portal
// or signs in / out. avatar/animator.js drives idle, walk / run, jump and landing.
//
// `holder` is what the caller positions and turns (the animator owns the inner root's bob and
// bank). Nothing here throws: a blocked CDN leaves the default look.
import { Group } from 'three'
import * as bloxity from '../bloxity.js'
import { PLAYER_DIMS, PROPORTIONS } from '../config.js'
import { disposeAnimator, makeAnimator } from './animator.js'
import { buildDefaultCharacter, loadBaseCharacter } from './character.js'
import { applyProportions, attachEquippedAccessories } from './loader.js'

// Frees what a dressed character owns: loader.js gives each one its own materials, skin and
// accessory textures (the base rig's geometry is shared by every clone and stays). The procedural
// stand-in shares cached materials, so it frees nothing.
function disposeCharacter(root) {
  if (!root?.userData.dressed) return
  const seen = new Set()
  root.traverse((o) => {
    if (!o.isMesh && !o.isSkinnedMesh) return
    const m = o.material
    if (!m || seen.has(m)) return
    seen.add(m)
    m.map?.dispose()
    m.dispose()
  })
}

export class PlayerAvatar {
  // equippedFn: () => the equipped table to wear (null = the default Bloxity look).
  constructor({ equipped = () => (bloxity.authState.user ? bloxity.getEquippedAvatar() : null), proportions, skinUrl, live = true } = {}) {
    this.holder = new Group()
    this.root = null
    this.animator = null
    this.generation = 0
    this.heightScale = 1 // the proportions' height stretch (for the name tag)
    this.equippedFn = equipped
    this.proportionsFn = proportions ?? (() => (bloxity.authState.user ? bloxity.getProportions() : null))
    this.skinUrlFn = skinUrl ?? (() => (bloxity.authState.user ? bloxity.getSkinTextureUrl() : null))
    this.onChange = null // (avatar) after a new look is in
    this.shadows = true
    this.unsubscribers = []
    this.set(buildDefaultCharacter())
    this.load()
    if (live) {
      let signedIn = null
      this.unsubscribers.push(
        bloxity.subscribeAuth((s) => {
          const now = !!s.user
          if (now !== signedIn) {
            signedIn = now
            this.load()
          }
        }),
        bloxity.onAvatarChanged(() => this.load()),
        bloxity.onProportionsChanged(() => this.applyProportions()),
      )
    }
  }

  get height() {
    return PLAYER_DIMS.height * this.heightScale
  }

  set(next) {
    if (this.root) {
      this.holder.remove(this.root)
      disposeAnimator(this.animator)
      disposeCharacter(this.root)
    }
    this.root = next
    this.root.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) o.castShadow = this.shadows
    })
    this.holder.add(next)
    this.animator = makeAnimator(next)
    this.onChange?.(this)
  }

  setShadows(on) {
    this.shadows = on
    this.root?.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) o.castShadow = on
    })
  }

  applyProportions() {
    const p = this.proportionsFn()
    applyProportions(this.root, p)
    const h = Number(p?.height)
    this.heightScale = Number.isFinite(h) ? Math.min(PROPORTIONS.height.max, Math.max(PROPORTIONS.height.min, h)) : 1
    this.onChange?.(this)
  }

  // The SDK fires twice per change (optimistic + confirmed): only the newest load may land.
  async load() {
    const mine = ++this.generation
    try {
      const group = await loadBaseCharacter()
      if (mine !== this.generation) return
      await attachEquippedAccessories(group, this.equippedFn() ?? {}, { skinTextureUrl: this.skinUrlFn() })
      if (mine !== this.generation) {
        group.userData.dressed = true
        disposeCharacter(group) // superseded (or disposed) while loading
        return
      }
      group.userData.dressed = true
      this.set(group)
      this.applyProportions()
    } catch (err) {
      console.warn('[avatar] load failed, keeping the default look', err)
    }
  }

  // input: { grounded, speed, verticalVelocity, turn }
  update(dt, input) {
    this.animator?.update(dt, input)
  }

  dispose() {
    for (const off of this.unsubscribers.splice(0)) off()
    this.generation++
    disposeAnimator(this.animator)
    disposeCharacter(this.root)
    this.holder.parent?.remove(this.holder)
  }
}
