import './canvas.css'

export function Example() {
  return (
    <helix-stage>
      <helix-canvas
        controls="zoom fullscreen"
        id="plan"
        label="Release plan"
      >
        <helix-canvas-node
          height={64}
          name="plan"
          width={160}
          x={0}
          y={0}
        >
          Plan
        </helix-canvas-node>

        <helix-canvas-node
          height={64}
          name="build"
          tone="info"
          width={160}
          x={320}
          y={0}
        >
          Build
        </helix-canvas-node>

        <helix-canvas-node
          height={64}
          name="docs"
          width={160}
          x={320}
          y={160}
        >
          Write the docs
        </helix-canvas-node>

        <helix-canvas-node
          height={64}
          name="review"
          width={160}
          x={640}
          y={80}
        >
          Review
        </helix-canvas-node>

        <helix-canvas-node
          height={64}
          name="ship"
          tone="success"
          width={160}
          x={960}
          y={80}
        >
          Ship
        </helix-canvas-node>

        <helix-canvas-edge
          from="plan"
          to="build"
        ></helix-canvas-edge>

        <helix-canvas-edge
          from="plan"
          to="docs"
        ></helix-canvas-edge>

        <helix-canvas-edge
          from="build"
          to="review"
        ></helix-canvas-edge>

        <helix-canvas-edge
          from="docs"
          to="review"
        ></helix-canvas-edge>

        <helix-canvas-edge
          from="review"
          to="ship"
        ></helix-canvas-edge>
      </helix-canvas>

      <helix-stage-panel
        label="Release plan"
        slot="top-start"
      >
        <helix-text
          as="h2"
          scale="title"
        >
          Release plan
        </helix-text>
        <helix-text scale="caption">Five steps, one in progress</helix-text>
      </helix-stage-panel>

      <helix-stage-panel
        label="Key"
        slot="bottom-end"
      >
        <helix-flex
          gap="xs"
          wrap
        >
          <helix-tag tone="info">In progress</helix-tag>
          <helix-tag tone="success">Goal</helix-tag>
        </helix-flex>
      </helix-stage-panel>

      <helix-canvas-minimap
        for="plan"
        slot="bottom-end"
      ></helix-canvas-minimap>
    </helix-stage>
  )
}
