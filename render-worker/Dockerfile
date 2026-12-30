# Zukhti real-render worker: Blender (Cycles, GPU) as a RunPod serverless endpoint.
FROM nvidia/cuda:12.4.1-runtime-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-pip wget xz-utils ca-certificates \
      libx11-6 libxi6 libxxf86vm1 libxfixes3 libxrender1 libxkbcommon0 libsm6 libice6 libgl1 libegl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

ARG BLENDER_VERSION=5.1.2
ARG BLENDER_SERIES=5.1
RUN wget -q https://download.blender.org/release/Blender${BLENDER_SERIES}/blender-${BLENDER_VERSION}-linux-x64.tar.xz -O /tmp/blender.tar.xz \
    && tar -xf /tmp/blender.tar.xz -C /opt \
    && mv /opt/blender-${BLENDER_VERSION}-linux-x64 /opt/blender \
    && rm /tmp/blender.tar.xz

RUN pip3 install --no-cache-dir runpod==1.7.9

# Starter furniture and materials (Poly Haven, CC0), baked in so renders never wait for them.
COPY library.json fetch_library.py /worker/
RUN python3 /worker/fetch_library.py /worker/library 2k

COPY render_job.py library.py handler.py /worker/
ENV BLENDER_BIN=/opt/blender/blender
# Lets RunPod find the NVIDIA driver (OptiX/CUDA) at run time.
ENV NVIDIA_DRIVER_CAPABILITIES=compute,utility,graphics

CMD ["python3", "-u", "/worker/handler.py"]
